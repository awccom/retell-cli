import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "fs";
import { join } from "path";
import { tmpdir } from "os";
import {
  updatePromptsCommand,
  detectRemoteConflict,
  mergeStates,
} from "./update";
import * as retellClient from "../../services/retell-client";
import * as promptResolver from "../../services/prompt-resolver";
import * as outputFormatter from "../../services/output-formatter";

vi.mock("../../services/retell-client");
vi.mock("../../services/prompt-resolver");
vi.mock("../../services/output-formatter", async () => {
  const actual = await vi.importActual("../../services/output-formatter");
  return {
    ...actual,
    outputJson: vi.fn(),
    outputError: vi.fn(),
    handleSdkError: vi.fn(),
  };
});

describe("detectRemoteConflict", () => {
  const local = { llm_id: "llm_1", version: 3, remote_modified_at: 1000 };
  const remote = {
    resource_id: "llm_1",
    version: 3,
    last_modification_timestamp: 1000,
  };

  it("flags a newer remote modification timestamp even when version is unchanged", () => {
    expect(
      detectRemoteConflict(local, {
        ...remote,
        last_modification_timestamp: 2000,
      }),
    ).toMatchObject({ reason: "remote_modified" });
  });

  it("returns null when timestamp, version, and resource all match", () => {
    expect(detectRemoteConflict(local, remote)).toBeNull();
  });

  it("flags a newer remote version even when timestamps match", () => {
    expect(
      detectRemoteConflict(local, { ...remote, version: 4 }),
    ).toMatchObject({ reason: "remote_version_newer" });
  });

  it("flags a repointed agent (different resource id) even if it looks older", () => {
    expect(
      detectRemoteConflict(local, {
        resource_id: "llm_2",
        version: 1,
        last_modification_timestamp: 500,
      }),
    ).toMatchObject({
      reason: "resource_changed",
      local_resource_id: "llm_1",
      remote_resource_id: "llm_2",
    });
  });

  it("ignores timestamp/version bumps when the prompt content fingerprint is unchanged", () => {
    // Publishing or creating a draft copy bumps both without changing prompts
    expect(
      detectRemoteConflict(
        { ...local, remote_prompt_hash: "abc" },
        {
          ...remote,
          version: 4,
          last_modification_timestamp: 9000,
          prompt_hash: "abc",
        },
      ),
    ).toBeNull();
  });

  it("flags a changed prompt content fingerprint even if timestamps match", () => {
    expect(
      detectRemoteConflict(
        { ...local, remote_prompt_hash: "abc" },
        { ...remote, prompt_hash: "def" },
      ),
    ).toMatchObject({ reason: "remote_modified" });
  });

  it("still flags a repointed agent when fingerprints are present", () => {
    expect(
      detectRemoteConflict(
        { ...local, remote_prompt_hash: "abc" },
        { ...remote, resource_id: "llm_2", prompt_hash: "abc" },
      ),
    ).toMatchObject({ reason: "resource_changed" });
  });

  it("falls back to version comparison for legacy metadata without a timestamp", () => {
    expect(
      detectRemoteConflict(
        { llm_id: "llm_1", version: 3 },
        { ...remote, version: 4, last_modification_timestamp: 2000 },
      ),
    ).toMatchObject({ reason: "remote_version_newer" });
    expect(
      detectRemoteConflict(
        { llm_id: "llm_1", version: 4 },
        { ...remote, version: 4, last_modification_timestamp: 2000 },
      ),
    ).toBeNull();
  });
});

describe("mergeStates", () => {
  it("keeps remote tools/edges and replaces only state_prompt", () => {
    const merged = mergeStates(
      [{ name: "greet", state_prompt: "new text" }],
      [
        {
          name: "greet",
          state_prompt: "old text",
          tools: [{ type: "end_call", name: "end" }],
          edges: [{ destination_state_name: "next", description: "go" }],
        },
      ],
    );
    expect(merged).toEqual([
      {
        name: "greet",
        state_prompt: "new text",
        tools: [{ type: "end_call", name: "end" }],
        edges: [{ destination_state_name: "next", description: "go" }],
      },
    ]);
  });

  it("adds new local states and drops states removed locally", () => {
    const merged = mergeStates(
      [{ name: "added", state_prompt: "a" }],
      [{ name: "removed", state_prompt: "r", tools: [] }],
    );
    expect(merged).toEqual([{ name: "added", state_prompt: "a" }]);
  });

  it("returns undefined when there are no local states", () => {
    expect(mergeStates(undefined, [{ name: "x" }])).toBeUndefined();
  });
});

describe("updatePromptsCommand", () => {
  let baseDir: string;
  let agentDir: string;
  let mockClient: any;
  const agentId = "agent_1";

  function writeMetadata(extra: Record<string, unknown> = {}) {
    writeFileSync(
      join(agentDir, "metadata.json"),
      JSON.stringify({
        type: "retell-llm",
        agent_name: "Support",
        llm_id: "llm_1",
        version: 3,
        remote_modified_at: 1000,
        pulled_at: "2026-01-01T00:00:00.000Z",
        ...extra,
      }),
    );
  }

  function mockRemote(
    version: number,
    ts: number,
    llmId = "llm_1",
    agent?: { version: number; isPublished: boolean; engineVersion?: number },
  ) {
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "retell-llm",
      llmId,
      agentName: "Support",
      ...(agent && { agent }),
      prompts: {
        llm_id: llmId,
        version,
        last_modification_timestamp: ts,
        general_prompt: "remote prompt",
      },
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(outputFormatter.outputError).mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-31T12:00:00Z"));
    baseDir = mkdtempSync(join(tmpdir(), "retell-prompts-"));
    agentDir = join(baseDir, agentId);
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(join(agentDir, "general_prompt.md"), "local prompt");
    writeMetadata();
    mockClient = {
      conversationFlow: { update: vi.fn().mockResolvedValue({}) },
      llm: {
        update: vi
          .fn()
          .mockResolvedValue({ version: 3, last_modification_timestamp: 5000 }),
      },
      agent: {
        createVersion: vi.fn().mockResolvedValue({
          version: 8,
          is_published: false,
          response_engine: { type: "retell-llm", llm_id: "llm_1", version: 4 },
        }),
      },
    };
    vi.mocked(retellClient.getRetellClient).mockReturnValue(mockClient);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(baseDir, { recursive: true, force: true });
  });

  function expectNoWrites() {
    expect(mockClient.agent.createVersion).not.toHaveBeenCalled();
    expect(mockClient.llm.update).not.toHaveBeenCalled();
    expect(mockClient.conversationFlow.update).not.toHaveBeenCalled();
    expect(outputFormatter.outputJson).not.toHaveBeenCalled();
  }

  it.each([{}, { force: true }, { dryRun: true }])(
    "stops stale pulls after conversion with a safe re-pull command %j",
    async (options) => {
      vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
        type: "conversation-flow",
        flowId: "flow_2",
        agentName: "Support",
        agent: { version: 7, isPublished: true },
        prompts: {
          conversation_flow_id: "flow_2",
          version: 1,
          global_prompt: "converted",
          nodes: [],
        },
      });
      await updatePromptsCommand(agentId, { source: baseDir, ...options });
      expectNoWrites();
      expect(outputFormatter.outputError).toHaveBeenCalledWith(
        expect.stringContaining(`retell prompts pull ${agentId} --output`),
        "TYPE_MISMATCH",
      );
      expect(readFileSync(join(agentDir, "general_prompt.md"), "utf8")).toBe(
        "local prompt",
      );
    },
  );

  it.each([true, false])(
    "does not add a first state, even with force (dryRun=%s)",
    async (dryRun) => {
      mockRemote(3, 1000, "llm_1", { version: 7, isPublished: true });
      mkdirSync(join(agentDir, "states"));
      writeFileSync(
        join(agentDir, "states", "hello.md"),
        "# State: hello\n\nHi",
      );
      await updatePromptsCommand(agentId, {
        source: baseDir,
        force: true,
        dryRun,
      });
      expectNoWrites();
      expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringMatching(/conversation flow.*prompts pull/i),
        }),
      );
    },
  );

  it("blocks retired stateful engines before drafting even without local state files", async () => {
    vi.setSystemTime(new Date("2027-02-01T00:00:00Z"));
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "retell-llm",
      llmId: "llm_1",
      agentName: "Support",
      agent: { version: 7, isPublished: true },
      prompts: {
        llm_id: "llm_1",
        version: 3,
        general_prompt: "Hi",
        states: [{ name: "hello", state_prompt: "Hi" }],
      },
    });
    await updatePromptsCommand(agentId, { source: baseDir, force: true });
    expectNoWrites();
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("2027-02-01"),
      }),
    );
  });

  it("updates when the remote is unchanged and records the new remote state", async () => {
    mockRemote(3, 1000);

    await updatePromptsCommand(agentId, { source: baseDir });

    expect(outputFormatter.outputError).not.toHaveBeenCalled();
    expect(mockClient.llm.update).toHaveBeenCalledWith(
      "llm_1",
      expect.objectContaining({ general_prompt: "local prompt" }),
    );
    const metadata = JSON.parse(
      readFileSync(join(agentDir, "metadata.json"), "utf-8"),
    );
    expect(metadata.remote_modified_at).toBe(5000);
  });

  describe("published agents", () => {
    it("refuses to write if the returned draft uses a different engine", async () => {
      mockRemote(3, 1000, "llm_1", { version: 7, isPublished: true });
      mockClient.agent.createVersion.mockResolvedValue({
        version: 8,
        response_engine: {
          type: "conversation-flow",
          conversation_flow_id: "flow_2",
        },
      });
      await updatePromptsCommand(agentId, { source: baseDir, force: true });
      expect(mockClient.agent.createVersion).toHaveBeenCalledTimes(1);
      expect(mockClient.llm.update).not.toHaveBeenCalled();
      expect(mockClient.conversationFlow.update).not.toHaveBeenCalled();
      expect(outputFormatter.outputError).toHaveBeenCalledWith(
        expect.stringContaining("prompts pull"),
        "REMOTE_CHANGED",
        expect.objectContaining({
          draft_created: { base_version: 7 },
          agent_version: 8,
        }),
      );
    });

    it("creates a draft from the published version and writes to it", async () => {
      mockRemote(3, 1000, "llm_1", {
        version: 7,
        isPublished: true,
        engineVersion: 3,
      });
      mockClient.llm.update.mockResolvedValue({
        version: 4,
        last_modification_timestamp: 6000,
        general_prompt: "local prompt",
      });

      await updatePromptsCommand(agentId, { source: baseDir });

      expect(outputFormatter.outputError).not.toHaveBeenCalled();
      expect(mockClient.agent.createVersion).toHaveBeenCalledWith(agentId, {
        base_version: 7,
      });
      // Writes target the new draft's LLM version, never the published one
      expect(mockClient.llm.update).toHaveBeenCalledWith(
        "llm_1",
        expect.objectContaining({ general_prompt: "local prompt", version: 4 }),
      );
      expect(outputFormatter.outputJson).toHaveBeenCalledWith(
        expect.objectContaining({
          agent_version: 8,
          draft_created: { base_version: 7 },
        }),
      );
      const metadata = JSON.parse(
        readFileSync(join(agentDir, "metadata.json"), "utf-8"),
      );
      expect(metadata).toMatchObject({ version: 4, remote_modified_at: 6000 });
      expect(typeof metadata.remote_prompt_hash).toBe("string");
    });

    it("reports the created draft when the write fails afterwards", async () => {
      mockRemote(3, 1000, "llm_1", {
        version: 7,
        isPublished: true,
        engineVersion: 3,
      });
      const apiError = new Error("write failed");
      mockClient.llm.update.mockReturnValue(Promise.reject(apiError));

      await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

      expect(mockClient.agent.createVersion).toHaveBeenCalled();
      expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
        apiError,
        expect.objectContaining({
          draft_created: { base_version: 7 },
          agent_version: 8,
          note: expect.stringContaining("re-running"),
        }),
      );
    });

    it("does not create a draft when the latest version is already a draft", async () => {
      mockRemote(3, 1000, "llm_1", {
        version: 7,
        isPublished: false,
        engineVersion: 3,
      });

      await updatePromptsCommand(agentId, { source: baseDir });

      expect(mockClient.agent.createVersion).not.toHaveBeenCalled();
      expect(mockClient.llm.update).toHaveBeenCalledWith(
        "llm_1",
        expect.objectContaining({ version: 3 }),
      );
      expect(outputFormatter.outputJson).toHaveBeenCalledWith(
        expect.not.objectContaining({ draft_created: expect.anything() }),
      );
    });

    it("does not create a draft when the update is refused for a conflict", async () => {
      mockRemote(3, 2000, "llm_1", {
        version: 7,
        isPublished: true,
        engineVersion: 3,
      });
      vi.mocked(outputFormatter.outputError).mockImplementation(() => {
        throw new Error("exit");
      });

      await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

      expect(outputFormatter.outputError).toHaveBeenCalledWith(
        expect.any(String),
        "REMOTE_CHANGED",
        expect.anything(),
      );
      expect(mockClient.agent.createVersion).not.toHaveBeenCalled();
      expect(mockClient.llm.update).not.toHaveBeenCalled();
    });

    it("reports would_create_draft in dry-run without creating one", async () => {
      mockRemote(3, 1000, "llm_1", {
        version: 7,
        isPublished: true,
        engineVersion: 3,
      });

      await updatePromptsCommand(agentId, { source: baseDir, dryRun: true });

      expect(mockClient.agent.createVersion).not.toHaveBeenCalled();
      expect(mockClient.llm.update).not.toHaveBeenCalled();
      expect(outputFormatter.outputJson).toHaveBeenCalledWith(
        expect.objectContaining({ would_create_draft: true }),
      );
    });
  });

  it("validates remote escalation tools carried by merged states before drafting", async () => {
    vi.setSystemTime(new Date("2026-12-16T00:00:00Z"));
    mkdirSync(join(agentDir, "states"));
    writeFileSync(
      join(agentDir, "states", "greet.md"),
      "# State: greet\n\nupdated",
    );
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "retell-llm",
      llmId: "llm_1",
      agentName: "Support",
      agent: { version: 7, isPublished: true },
      prompts: {
        llm_id: "llm_1",
        version: 3,
        general_prompt: "test",
        states: [
          {
            name: "greet",
            state_prompt: "original",
            tools: [{ type: "escalate_chat", name: "handoff" }],
          } as any,
        ],
      },
    });
    await updatePromptsCommand(agentId, { source: baseDir, force: true });
    expectNoWrites();
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("handoff_message"),
      }),
    );
  });

  it("preserves remote state tools and edges when updating state prompts", async () => {
    mkdirSync(join(agentDir, "states"));
    writeFileSync(
      join(agentDir, "states", "greet.md"),
      "# State: greet\n\nlocal state text",
    );
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "retell-llm",
      llmId: "llm_1",
      agentName: "Support",
      prompts: {
        llm_id: "llm_1",
        version: 3,
        last_modification_timestamp: 1000,
        general_prompt: "remote prompt",
        states: [
          {
            name: "greet",
            state_prompt: "remote state text",
            edges: [{ destination_state_name: "greet", description: "repeat" }],
            tools: [{ type: "end_call", name: "end" }],
          } as any,
        ],
      },
    });

    await updatePromptsCommand(agentId, { source: baseDir });

    expect(mockClient.llm.update).toHaveBeenCalledWith(
      "llm_1",
      expect.objectContaining({
        states: [
          {
            name: "greet",
            state_prompt: "local state text",
            edges: [{ destination_state_name: "greet", description: "repeat" }],
            tools: [{ type: "end_call", name: "end" }],
          },
        ],
      }),
    );
  });

  it("refuses with REMOTE_CHANGED when the remote was modified after pull", async () => {
    mockRemote(3, 2000);
    // outputError exits the process in real runs; emulate that here
    vi.mocked(outputFormatter.outputError).mockImplementation(() => {
      throw new Error("exit");
    });

    await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

    expect(outputFormatter.outputError).toHaveBeenCalledWith(
      expect.stringContaining("changed since they were pulled"),
      "REMOTE_CHANGED",
      expect.objectContaining({ reason: "remote_modified" }),
    );
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });

  it("refuses with METADATA_NOT_FOUND and a resync hint when metadata.json is missing", async () => {
    rmSync(join(agentDir, "metadata.json"));
    vi.mocked(outputFormatter.outputError).mockImplementation(() => {
      throw new Error("exit");
    });

    await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

    expect(outputFormatter.outputError).toHaveBeenCalledWith(
      expect.stringContaining(`retell prompts pull ${agentId}`),
      "METADATA_NOT_FOUND",
    );
    expect(promptResolver.resolvePromptSource).not.toHaveBeenCalled();
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });

  it("refuses when the agent now points at a different LLM", async () => {
    mockRemote(1, 500, "llm_2");
    vi.mocked(outputFormatter.outputError).mockImplementation(() => {
      throw new Error("exit");
    });

    await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

    expect(outputFormatter.outputError).toHaveBeenCalledWith(
      expect.stringContaining("llm_2"),
      "REMOTE_CHANGED",
      expect.objectContaining({ reason: "resource_changed" }),
    );
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });

  it("reports (but does not fail on) a metadata refresh failure and keeps metadata intact", async () => {
    mockRemote(3, 1000);
    const metadataPath = join(agentDir, "metadata.json");
    const before = readFileSync(metadataPath, "utf-8");
    // A directory at the temp path makes the atomic write fail
    mkdirSync(`${metadataPath}.tmp`);

    await updatePromptsCommand(agentId, { source: baseDir });

    expect(outputFormatter.outputError).not.toHaveBeenCalled();
    expect(mockClient.llm.update).toHaveBeenCalled();
    expect(outputFormatter.outputJson).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Prompts updated successfully (draft version)",
        warning: expect.stringContaining("could not be refreshed"),
      }),
    );
    expect(readFileSync(metadataPath, "utf-8")).toBe(before);
  });

  it.each(["llm_1", undefined])(
    "never forces a different or unverified LLM id (%s)",
    async (llm_id) => {
      writeMetadata({ llm_id });
      mockRemote(1, 500, "llm_2", { version: 7, isPublished: true });
      await updatePromptsCommand(agentId, { source: baseDir, force: true });
      expectNoWrites();
      expect(outputFormatter.outputError).toHaveBeenCalledWith(
        expect.stringContaining("prompts pull"),
        "REMOTE_CHANGED",
        expect.objectContaining({ reason: "resource_changed" }),
      );
    },
  );

  it("does not persist a stale baseline when the update response omits version/timestamp", async () => {
    mockRemote(3, 1000);
    mockClient.llm.update.mockResolvedValue({});
    const metadataPath = join(agentDir, "metadata.json");
    const before = readFileSync(metadataPath, "utf-8");

    await updatePromptsCommand(agentId, { source: baseDir });

    expect(mockClient.llm.update).toHaveBeenCalled();
    expect(outputFormatter.outputJson).toHaveBeenCalledWith(
      expect.objectContaining({
        warning: expect.stringContaining("did not include the new version"),
      }),
    );
    expect(readFileSync(metadataPath, "utf-8")).toBe(before);
  });

  it.each([true, false])(
    "never forces a different flow id (dryRun=%s)",
    async (dryRun) => {
      writeFileSync(
        join(agentDir, "metadata.json"),
        JSON.stringify({
          type: "conversation-flow",
          agent_name: "Support",
          conversation_flow_id: "flow_1",
          version: 3,
          remote_modified_at: 1000,
          pulled_at: "2026-01-01T00:00:00.000Z",
        }),
      );
      writeFileSync(join(agentDir, "global_prompt.md"), "local global");
      writeFileSync(
        join(agentDir, "nodes.json"),
        JSON.stringify([{ id: "n1" }]),
      );
      vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
        type: "conversation-flow",
        flowId: "flow_2",
        agentName: "Support",
        agent: { version: 7, isPublished: true },
        prompts: {
          conversation_flow_id: "flow_2",
          version: 1,
          last_modification_timestamp: 500,
          global_prompt: "remote global",
          nodes: [],
        },
      });
      await updatePromptsCommand(agentId, {
        source: baseDir,
        force: true,
        dryRun,
      });
      expectNoWrites();
      expect(outputFormatter.outputError).toHaveBeenCalledWith(
        expect.stringContaining("prompts pull"),
        "REMOTE_CHANGED",
        expect.objectContaining({ reason: "resource_changed" }),
      );
    },
  );

  it("rejects invalid escalation nodes before creating a draft", async () => {
    writeMetadata({
      type: "conversation-flow",
      llm_id: undefined,
      conversation_flow_id: "flow_1",
    });
    writeFileSync(join(agentDir, "global_prompt.md"), "local global");
    writeFileSync(
      join(agentDir, "nodes.json"),
      JSON.stringify([{ id: "n", type: "escalate_chat" }]),
    );
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "conversation-flow",
      flowId: "flow_1",
      agentName: "Support",
      agent: { version: 7, isPublished: true },
      prompts: {
        conversation_flow_id: "flow_1",
        version: 3,
        global_prompt: "test",
        nodes: [],
      },
    });
    await updatePromptsCommand(agentId, { source: baseDir, force: true });
    expectNoWrites();
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("handoff_message"),
      }),
    );
  });

  it("updates a fresh converted flow without losing node tools or transitions", async () => {
    vi.setSystemTime(new Date("2027-02-01T00:00:00Z"));
    writeMetadata({
      type: "conversation-flow",
      llm_id: undefined,
      conversation_flow_id: "flow_1",
    });
    const nodes = [
      {
        id: "one",
        tool_ids: ["lookup"],
        edges: [{ destination_node_id: "two" }],
      },
      { id: "two" },
    ];
    writeFileSync(join(agentDir, "global_prompt.md"), "local global");
    writeFileSync(
      join(agentDir, "nodes.json"),
      JSON.stringify([
        {
          ...nodes[0],
          model_choice: { type: "cascading", model: "gpt-5.4-mini" },
        },
        nodes[1],
      ]),
    );
    vi.mocked(promptResolver.resolvePromptSource).mockResolvedValue({
      type: "conversation-flow",
      flowId: "flow_1",
      agentName: "Support",
      agent: { version: 7, isPublished: true },
      prompts: {
        conversation_flow_id: "flow_1",
        version: 3,
        global_prompt: "converted",
        nodes,
      },
    });
    mockClient.agent.createVersion.mockResolvedValue({
      version: 8,
      response_engine: {
        type: "conversation-flow",
        conversation_flow_id: "flow_1",
        version: 4,
      },
    });
    await updatePromptsCommand(agentId, { source: baseDir });
    expect(mockClient.conversationFlow.update).toHaveBeenCalledWith("flow_1", {
      global_prompt: "local global",
      nodes: [
        { ...nodes[0], model_config: { primary: { model: "gpt-5.4-mini" } } },
        nodes[1],
      ],
      version: 4,
    });
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });

  it("overwrites the remote when --force is set", async () => {
    mockRemote(4, 2000);

    await updatePromptsCommand(agentId, { source: baseDir, force: true });

    expect(outputFormatter.outputError).not.toHaveBeenCalled();
    expect(mockClient.llm.update).toHaveBeenCalled();
  });

  it("reports the conflict in dry-run output without updating", async () => {
    mockRemote(3, 2000);

    await updatePromptsCommand(agentId, { source: baseDir, dryRun: true });

    expect(mockClient.llm.update).not.toHaveBeenCalled();
    expect(outputFormatter.outputJson).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Dry run - no changes applied",
        remote_conflict: expect.objectContaining({ reason: "remote_modified" }),
      }),
    );
  });

  it("uses version comparison for metadata from older CLI releases", async () => {
    writeMetadata({ remote_modified_at: undefined });
    mockRemote(4, 2000);
    vi.mocked(outputFormatter.outputError).mockImplementation(() => {
      throw new Error("exit");
    });

    await updatePromptsCommand(agentId, { source: baseDir }).catch(() => {});

    expect(outputFormatter.outputError).toHaveBeenCalledWith(
      expect.any(String),
      "REMOTE_CHANGED",
      expect.objectContaining({ reason: "remote_version_newer" }),
    );
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });
});
