/**
 * LLMs Create Command
 *
 * Creates a new Retell LLM response engine.
 * Usage: retell llms create [--file <path>] [--general-prompt <str>] [options]
 */

import { migrateLlm } from "../../services/model-config";
import { getRetellClient } from "../../services/retell-client";
import {
  outputJson,
  handleSdkError,
  filterFields,
} from "../../services/output-formatter";
import { readJsonObjectFile } from "../../services/json-arg";
import { assertSinglePrompt } from "../../services/multi-prompt";
import type { LlmCreateParams } from "retell-sdk/resources/llm";

export interface CreateLlmOptions {
  file?: string;
  generalPrompt?: string;
  model?: string;
  s2sModel?: string;
  startSpeaker?: string;
  beginMessage?: string;
  fields?: string;
}

export async function createLlmCommand(
  options: CreateLlmOptions = {},
): Promise<void> {
  try {
    let params: LlmCreateParams;

    if (options.file) {
      const simpleFlags = [
        options.generalPrompt !== undefined && "--general-prompt",
        options.model !== undefined && "--model",
        options.s2sModel !== undefined && "--s2s-model",
        options.startSpeaker !== undefined && "--start-speaker",
        options.beginMessage !== undefined && "--begin-message",
      ].filter(Boolean);
      if (simpleFlags.length > 0) {
        throwValidation(
          `--file is mutually exclusive with ${simpleFlags.join(", ")}. Put all fields in the JSON body.`,
        );
      }
      params = readJsonObjectFile(
        options.file,
        "--file",
      ) as unknown as LlmCreateParams;
      migrateLlm(params);
    } else {
      params = {};
      if (options.generalPrompt !== undefined)
        params.general_prompt = options.generalPrompt;
      if (options.model !== undefined && options.s2sModel !== undefined)
        throwValidation("--model and --s2s-model are mutually exclusive");
      if (options.model !== undefined) {
        if (!options.model.trim()) throwValidation("--model must not be empty");
        params.model_config = {
          type: "cascading",
          primary: {
            model:
              options.model as LlmCreateParams.CascadingModelConfig.Primary["model"],
          },
        };
      }
      if (options.s2sModel !== undefined) {
        if (!options.s2sModel.trim())
          throwValidation("--s2s-model must not be empty");
        params.model_config = {
          type: "s2s",
          primary: {
            model:
              options.s2sModel as LlmCreateParams.S2SModelConfig.Primary["model"],
          },
        };
      }
      if (options.startSpeaker) {
        if (!["user", "agent"].includes(options.startSpeaker))
          throwValidation("--start-speaker must be 'user' or 'agent'");
        params.start_speaker = options.startSpeaker as "user" | "agent";
      }
      if (options.beginMessage !== undefined)
        params.begin_message = options.beginMessage;
    }

    assertSinglePrompt(params);
    const client = getRetellClient();
    const llm = await client.llm.create(params);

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

function throwValidation(message: string): never {
  const err = new Error(message);
  err.name = "ValidationError";
  throw err;
}
