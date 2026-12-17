/**
 * Prompts Update Command
 *
 * Uploads local prompt changes to Retell.
 * Reads prompts from .retell-prompts/<agent_id>/ directory and updates
 * the agent's LLM config or conversation flow.
 */

import { validateLlmHandoffs } from "../../services/escalation";
import { migrateNodes } from "../../services/model-config";
import {
  readFileSync,
  existsSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "fs";
import { join } from "path";
import {
  resolvePromptSource,
  type PromptSource,
} from "../../services/prompt-resolver";
import { assertLlmEditAllowed } from "../../services/multi-prompt";
import { getRetellClient } from "../../services/retell-client";
import {
  outputJson,
  outputError,
  handleSdkError,
} from "../../services/output-formatter";
import { loadLocalPrompts } from "../../services/prompt-loader";
import { generateDiff } from "../../services/prompt-diff";
import { hashFlowPrompts, hashLlmPrompts } from "../../services/prompt-hash";
import { DEFAULT_PROMPTS_DIR, PROMPT_FILES } from "../../services/prompt-files";

/**
 * Options for the update command
 */
interface UpdateOptions {
  source?: string; // Source directory (default: .retell-prompts)
  dryRun?: boolean; // Preview changes without applying them
  force?: boolean; // Overwrite even if remote changed since last pull
}

/**
 * Metadata structure from local files
 */
interface LocalMetadata {
  type: "retell-llm" | "conversation-flow";
  agent_name: string;
  llm_id?: string;
  conversation_flow_id?: string;
  version: number;
  remote_modified_at?: number; // last_modification_timestamp at pull time
  remote_prompt_hash?: string; // fingerprint of remote prompt content at pull time
  pulled_at: string;
}

/**
 * Remote state relevant to conflict detection
 */
interface RemoteState {
  resource_id: string;
  version: number;
  last_modification_timestamp?: number;
  prompt_hash?: string;
}

/**
 * Describes why the remote is considered newer than the local copy
 */
export interface RemoteConflict {
  local_version: number;
  remote_version: number;
  local_modified_at?: number;
  remote_modified_at?: number;
  local_resource_id?: string;
  remote_resource_id: string;
  reason: "resource_changed" | "remote_modified" | "remote_version_newer";
}

/**
 * Detect whether the remote prompts changed since they were pulled.
 *
 * - A different LLM / conversation flow than the one pulled is always a
 *   conflict (the agent was repointed; local files belong to another resource).
 * - When both sides have a prompt-content fingerprint, only a change in prompt
 *   content is a conflict. Publishing or creating a draft copy bumps the
 *   timestamp/version without changing any prompt text, so those are ignored.
 * - Otherwise (metadata from older releases): a newer
 *   last_modification_timestamp, or a newer version, is a conflict.
 */
export function detectRemoteConflict(
  metadata: Pick<
    LocalMetadata,
    | "version"
    | "remote_modified_at"
    | "remote_prompt_hash"
    | "llm_id"
    | "conversation_flow_id"
  >,
  remote: RemoteState,
): RemoteConflict | null {
  const localResourceId = metadata.llm_id ?? metadata.conversation_flow_id;
  const base = {
    local_version: metadata.version,
    remote_version: remote.version,
    local_modified_at: metadata.remote_modified_at,
    remote_modified_at: remote.last_modification_timestamp,
    local_resource_id: localResourceId,
    remote_resource_id: remote.resource_id,
  };

  if (!localResourceId || localResourceId !== remote.resource_id) {
    return { ...base, reason: "resource_changed" };
  }

  if (
    typeof metadata.remote_prompt_hash === "string" &&
    typeof remote.prompt_hash === "string"
  ) {
    return remote.prompt_hash !== metadata.remote_prompt_hash
      ? { ...base, reason: "remote_modified" }
      : null;
  }

  if (
    typeof metadata.remote_modified_at === "number" &&
    typeof remote.last_modification_timestamp === "number" &&
    remote.last_modification_timestamp > metadata.remote_modified_at
  ) {
    return { ...base, reason: "remote_modified" };
  }

  if (
    typeof metadata.version === "number" &&
    typeof remote.version === "number" &&
    remote.version > metadata.version
  ) {
    return { ...base, reason: "remote_version_newer" };
  }

  return null;
}

/**
 * Validate agentId to prevent path traversal attacks
 *
 * @param agentId The agent ID to validate
 * @throws Error if agentId contains invalid characters
 */
function validateAgentId(agentId: string): void {
  if (
    agentId.includes("..") ||
    agentId.includes("/") ||
    agentId.includes("\\")
  ) {
    throw new Error(
      "Invalid agent ID: cannot contain path separators or traversal sequences",
    );
  }
}

/**
 * After a successful update, record the new remote state so the next update
 * from this same local copy isn't flagged as a conflict.
 *
 * Writes atomically (temp file + rename) so a failed write never truncates
 * metadata.json. Returns a warning string if the refresh failed; the remote
 * update already succeeded, so this is reported rather than fatal.
 */
function recordRemoteState(
  metadataPath: string,
  metadata: LocalMetadata,
  updated: { version?: number; last_modification_timestamp?: number } | null,
  promptHash: string | undefined,
): string | undefined {
  if (
    typeof updated?.version !== "number" ||
    typeof updated?.last_modification_timestamp !== "number"
  ) {
    // Don't persist values known to predate this write.
    return `Remote update succeeded, but the response did not include the new version/timestamp, so ${metadataPath} was not refreshed. The next update may report REMOTE_CHANGED; run 'retell prompts pull' to resync.`;
  }
  const next: LocalMetadata = {
    ...metadata,
    version: updated.version,
    remote_modified_at: updated.last_modification_timestamp,
    ...(promptHash !== undefined && { remote_prompt_hash: promptHash }),
  };
  const tmpPath = `${metadataPath}.tmp`;
  try {
    writeFileSync(tmpPath, JSON.stringify(next, null, 2));
    renameSync(tmpPath, metadataPath);
    return undefined;
  } catch (error: any) {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // Best-effort cleanup only.
    }
    return `Remote update succeeded, but ${metadataPath} could not be refreshed (${error?.message ?? error}). The next update may report REMOTE_CHANGED; run 'retell prompts pull' to resync.`;
  }
}

/**
 * Where an update will be written.
 */
interface DraftTarget {
  /** Agent draft version being edited (undefined if unknown) */
  agentVersion?: number;
  /** LLM / flow version to write to (undefined = API default, latest) */
  engineVersion?: number;
  /** Set when this command created the draft from a published version */
  createdFrom?: number;
}

/**
 * Published agent versions are read-only. If the agent's latest version is
 * published, create a new draft from it so the edit never touches the live
 * version. Otherwise write to the existing draft.
 */
async function ensureDraft(
  client: ReturnType<typeof getRetellClient>,
  agentId: string,
  source: Exclude<PromptSource, { type: "custom-llm" }>,
  pullHint: string,
): Promise<DraftTarget> {
  const { agent } = source;
  if (!agent?.isPublished) {
    return {
      agentVersion: agent?.version,
      engineVersion: agent?.engineVersion,
    };
  }
  if (typeof agent.version !== "number") {
    throw new Error(
      "Agent's latest version is published but its version number is unknown; cannot create a draft.",
    );
  }
  const draft = await client.agent.createVersion(agentId, {
    base_version: agent.version,
  });
  const engine = draft.response_engine;
  if (
    source.type === "retell-llm"
      ? engine?.type !== "retell-llm" || engine.llm_id !== source.llmId
      : engine?.type !== "conversation-flow" ||
        engine.conversation_flow_id !== source.flowId
  ) {
    return outputError(
      `Draft created with a different response engine. No prompts were written. ${pullHint}`,
      "REMOTE_CHANGED",
      {
        reason: "resource_changed",
        draft_created: { base_version: agent.version },
        agent_version: draft.version,
      },
    );
  }
  return {
    agentVersion: draft.version,
    engineVersion:
      "version" in engine && typeof engine.version === "number"
        ? engine.version
        : undefined,
    createdFrom: agent.version,
  };
}

/**
 * Report a failed write. If this command already created a draft, say so in
 * the error so the user knows it exists (a retry reuses it).
 */
function failAfterDraft(
  error: unknown,
  draftInfo: {
    draft_created?: { base_version: number };
    agent_version?: number;
  },
): never {
  if (draftInfo.draft_created) {
    return handleSdkError(error, {
      ...draftInfo,
      note: "A new draft was created before the write failed; re-running 'prompts update' will write to that draft.",
    });
  }
  return handleSdkError(error);
}

/**
 * Local state files only carry name + prompt text, but Retell stores tools,
 * edges, and other settings inside each state and replaces the whole array on
 * update. Start from the current remote state (same name) and replace only
 * state_prompt so that configuration is preserved.
 */
export function mergeStates(
  localStates: Array<{ name: string; state_prompt: string }> | undefined,
  remoteStates: Array<{ name: string; [key: string]: unknown }> | undefined,
): Array<Record<string, unknown>> | undefined {
  if (!localStates) return undefined;
  const remoteByName = new Map((remoteStates ?? []).map((s) => [s.name, s]));
  return localStates.map((local) => ({
    ...(remoteByName.get(local.name) ?? {}),
    name: local.name,
    state_prompt: local.state_prompt,
  }));
}

/**
 * Update prompts for an agent from local files
 *
 * @param agentId The unique agent ID to update prompts for
 * @param options Command options
 */
export async function updatePromptsCommand(
  agentId: string,
  options: UpdateOptions,
): Promise<void> {
  try {
    // Validate agent ID to prevent path traversal
    validateAgentId(agentId);

    // Determine source directory
    const baseDir = options.source || DEFAULT_PROMPTS_DIR;
    const agentDir = join(baseDir, agentId);

    // Check if directory exists
    if (!existsSync(agentDir)) {
      outputError(
        `Prompts directory not found: ${agentDir}. Run 'retell prompts pull ${agentId}' first.`,
        "DIRECTORY_NOT_FOUND",
      );
      return;
    }

    // Load and validate metadata
    const metadataPath = join(agentDir, PROMPT_FILES.METADATA);
    if (!existsSync(metadataPath)) {
      outputError(
        `metadata.json not found in ${agentDir}. The directory may be corrupted or a previous pull failed partway. Run 'retell prompts pull ${agentId}' to resync.`,
        "METADATA_NOT_FOUND",
      );
      return;
    }

    const metadata: LocalMetadata = JSON.parse(
      readFileSync(metadataPath, "utf-8"),
    );

    // Resolve current agent type to verify it matches local files
    const promptSource = await resolvePromptSource(agentId);

    // Handle custom LLM (not supported)
    if (promptSource.type === "custom-llm") {
      outputError(promptSource.error, "CUSTOM_LLM_NOT_SUPPORTED");
      return;
    }

    const pullHint = `Keep your local edits and pull into a new directory: 'retell prompts pull ${agentId} --output ./fresh-prompts'.`;
    if (metadata.type !== promptSource.type) {
      outputError(
        `Type mismatch: local files are ${metadata.type}, but agent uses ${promptSource.type}. ${pullHint}`,
        "TYPE_MISMATCH",
      );
      return;
    }

    // Detect remote changes made since the local copy was pulled
    const conflict = detectRemoteConflict(metadata, {
      resource_id:
        promptSource.type === "retell-llm"
          ? promptSource.llmId
          : promptSource.flowId,
      version: promptSource.prompts.version,
      last_modification_timestamp:
        promptSource.prompts.last_modification_timestamp,
      prompt_hash:
        promptSource.type === "retell-llm"
          ? hashLlmPrompts(promptSource.prompts)
          : hashFlowPrompts(promptSource.prompts),
    });

    // --force can override a content conflict, never a change of target.
    if (conflict?.reason === "resource_changed") {
      outputError(
        `Agent uses ${conflict.remote_resource_id}, but the local engine is ${conflict.local_resource_id || "unknown"}. ${pullHint}`,
        "REMOTE_CHANGED",
        { ...conflict },
      );
      return;
    }

    let localPrompts;
    try {
      localPrompts = loadLocalPrompts(agentId, agentDir);
    } catch (error: any) {
      outputError(error.message, "LOCAL_PROMPTS_ERROR");
      return;
    }
    if (localPrompts.type === "conversation-flow")
      migrateNodes(localPrompts.prompts, "nodes.json");
    let states: ReturnType<typeof mergeStates>;
    if (
      promptSource.type === "retell-llm" &&
      localPrompts.type === "retell-llm"
    ) {
      assertLlmEditAllowed(
        promptSource.prompts,
        localPrompts.prompts,
        ` ${pullHint}`,
      );
      // The merged array carries remote tools. Validate before creating any draft.
      states = mergeStates(
        localPrompts.prompts.states,
        promptSource.prompts.states as any,
      );
      validateLlmHandoffs({ states });
    }

    if (options.dryRun) {
      // Generate diff
      let diff;
      try {
        diff = generateDiff(agentId, localPrompts, promptSource);
      } catch (error: any) {
        outputError(error.message, "DIFF_GENERATION_ERROR");
        return;
      }

      // Output diff with dry-run message
      outputJson({
        message: "Dry run - no changes applied",
        ...diff,
        ...(promptSource.agent?.isPublished && {
          would_create_draft: true,
          note: `Agent version ${promptSource.agent.version} is published; a real update would create a new draft from it and leave the published version unchanged.`,
        }),
        ...(conflict && {
          remote_conflict: conflict,
          warning: `Remote prompts changed since last pull; a real update would be refused without --force. Run 'retell prompts pull ${agentId}' to sync.`,
        }),
      });
      return;
    }

    if (conflict && !options.force) {
      outputError(
        `Remote prompts changed since they were pulled (local version ${conflict.local_version}, remote version ${conflict.remote_version}). Updating would overwrite those changes. Run 'retell prompts pull ${agentId}' to sync (this overwrites local files), 'retell prompts diff ${agentId}' to compare, or re-run with --force to overwrite the remote.`,
        "REMOTE_CHANGED",
        { ...conflict },
      );
      return;
    }

    // Update based on type. Published versions are never modified: if the
    // latest agent version is published, edits go to a newly created draft.
    const client = getRetellClient();
    const target = await ensureDraft(client, agentId, promptSource, pullHint);
    const draftInfo = {
      ...(target.agentVersion !== undefined && {
        agent_version: target.agentVersion,
      }),
      ...(target.createdFrom !== undefined && {
        draft_created: { base_version: target.createdFrom },
      }),
    };
    const versionParam =
      target.engineVersion !== undefined
        ? { version: target.engineVersion }
        : {};

    if (
      promptSource.type === "retell-llm" &&
      localPrompts.type === "retell-llm"
    ) {
      const updated = await client.llm
        .update(promptSource.llmId, {
          ...(localPrompts.prompts as any),
          ...(states && { states }),
          ...versionParam,
        })
        .catch((error: unknown) => failAfterDraft(error, draftInfo));
      const warning = recordRemoteState(
        metadataPath,
        metadata,
        updated,
        updated ? hashLlmPrompts(updated) : undefined,
      );

      outputJson({
        message: "Prompts updated successfully (draft version)",
        agent_id: agentId,
        agent_name: promptSource.agentName,
        type: "retell-llm",
        llm_id: promptSource.llmId,
        ...draftInfo,
        ...(warning && { warning }),
        note: `Run 'retell agents publish ${agentId}' to publish changes to production`,
      });
    } else if (
      promptSource.type === "conversation-flow" &&
      localPrompts.type === "conversation-flow"
    ) {
      const updated = await client.conversationFlow
        .update(promptSource.flowId, {
          ...(localPrompts.prompts as any),
          ...versionParam,
        })
        .catch((error: unknown) => failAfterDraft(error, draftInfo));
      const warning = recordRemoteState(
        metadataPath,
        metadata,
        updated,
        updated ? hashFlowPrompts(updated as any) : undefined,
      );

      outputJson({
        message: "Prompts updated successfully (draft version)",
        agent_id: agentId,
        agent_name: promptSource.agentName,
        type: "conversation-flow",
        conversation_flow_id: promptSource.flowId,
        ...draftInfo,
        ...(warning && { warning }),
        note: `Run 'retell agents publish ${agentId}' to publish changes to production`,
      });
    }
  } catch (error) {
    // Handle JSON parsing errors
    if (error instanceof SyntaxError) {
      outputError(`Invalid JSON in file: ${error.message}`, "INVALID_JSON");
      return;
    }

    // Handle SDK errors
    handleSdkError(error);
  }
}
