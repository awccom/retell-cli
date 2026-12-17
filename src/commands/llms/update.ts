/**
 * LLMs Update Command
 *
 * Updates a Retell LLM. Body must come from a JSON file.
 * Usage: retell llms update <llm_id> --file <path> [--version <n>]
 */

import { migrateLlm } from "../../services/model-config";
import { getRetellClient } from "../../services/retell-client";
import {
  outputJson,
  handleSdkError,
  filterFields,
} from "../../services/output-formatter";
import { readJsonObjectFile } from "../../services/json-arg";
import {
  assertLlmEditAllowed,
  hasMultiPromptFields,
  multiPromptEditingEnded,
} from "../../services/multi-prompt";
import { parseNumericFlag } from "../../services/numeric-flag";
import type { LlmUpdateParams } from "retell-sdk/resources/llm";

export interface UpdateLlmOptions {
  file: string;
  version?: string;
  fields?: string;
}

export async function updateLlmCommand(
  llmId: string,
  options: UpdateLlmOptions,
): Promise<void> {
  try {
    const rawBody = readJsonObjectFile(options.file, "--file");
    if (Object.keys(rawBody).length === 0) {
      const err = new Error(
        "--file body is empty. Pass at least one mutation field (e.g. general_prompt, model_config).",
      );
      err.name = "ValidationError";
      throw err;
    }
    migrateLlm(rawBody);
    const body = rawBody as unknown as LlmUpdateParams;

    if (options.version !== undefined) {
      body.version = parseNumericFlag(options.version, "--version");
    }

    const client = getRetellClient();
    // After retirement even a general-prompt-only edit requires checking the target.
    if (hasMultiPromptFields(body) || multiPromptEditingEnded()) {
      const current = await client.llm.retrieve(
        llmId,
        body.version === undefined ? {} : { version: body.version },
      );
      assertLlmEditAllowed(current, body);
    }
    const llm = await client.llm.update(llmId, body);

    const output = options.fields
      ? filterFields(
          llm,
          options.fields.split(",").map((f) => f.trim()),
        )
      : llm;

    outputJson(output);
  } catch (error) {
    handleSdkError(error);
  }
}
