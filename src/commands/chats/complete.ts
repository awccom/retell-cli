/**
 * Chats Complete Command
 *
 * Sends a user message to an existing chat and gets the agent's completion.
 */

import type { ChatCreateChatCompletionParams } from "retell-sdk/resources/chat";
import { getRetellClient } from "../../services/retell-client";
import {
  outputJson,
  handleSdkError,
  filterFields,
} from "../../services/output-formatter";
import { requireNonEmpty } from "../../services/flag-guards";

export interface ChatCompleteOptions {
  chatId: string;
  content: string;
  idempotencyKey?: string;
  fields?: string;
}

export async function chatCompleteCommand(
  options: ChatCompleteOptions,
): Promise<void> {
  try {
    const body: ChatCreateChatCompletionParams = {
      chat_id: requireNonEmpty(options.chatId, "--chat-id"),
      content: requireNonEmpty(options.content, "--content"),
    };
    if (options.idempotencyKey !== undefined) {
      // Count Unicode code points without normalizing the caller's opaque key.
      const length = Array.from(options.idempotencyKey).length;
      if (length < 1 || length > 256) {
        const error = new Error("--idempotency-key must be 1–256 characters");
        error.name = "ValidationError";
        throw error;
      }
      body.idempotency_key = options.idempotencyKey;
    }
    const result = await getRetellClient().chat.createChatCompletion(body);

    const output = options.fields
      ? filterFields(
          result,
          options.fields.split(",").map((f) => f.trim()),
        )
      : result;

    outputJson(output);
  } catch (error) {
    handleSdkError(error);
  }
}
