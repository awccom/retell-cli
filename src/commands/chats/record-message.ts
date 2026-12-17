import { requireNonEmpty } from "../../services/flag-guards";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { getRetellClient } from "../../services/retell-client";

interface RecordMessageOptions {
  chatId: string;
  role: string;
  message: string;
  idempotencyKey: string;
}

function invalid(message: string): never {
  throw Object.assign(new Error(message), { name: "ValidationError" });
}

/** Record only. The same SDK endpoint sends a text on SMS chats. */
export async function recordChatMessageCommand(
  options: RecordMessageOptions,
): Promise<void> {
  try {
    const { chatId, role } = options;
    if (!chatId || !/^[a-zA-Z0-9_-]+$/.test(chatId))
      invalid("Expected a valid --chat-id");
    if (role !== "user" && role !== "transfer_target")
      invalid("--role must be user or transfer_target");
    const message = requireNonEmpty(options.message, "--message");
    const idempotency_key = requireNonEmpty(
      options.idempotencyKey,
      "--idempotency-key",
    );
    const client = getRetellClient();
    const chat = await client.chat.retrieve(chatId);
    if (
      chat?.chat_id !== chatId ||
      chat.chat_type !== "api_chat" ||
      chat.chat_status !== "ongoing" ||
      chat.is_escalated !== true
    ) {
      invalid(
        "Recording requires a matching ongoing, escalated API chat. SMS and unknown channels are refused because recording can send a text.",
      );
    }
    const receipt = await client.chat.recordMessage(
      chatId,
      { role, message, idempotency_key },
      { maxRetries: 0 },
    );
    outputJson(receipt);
  } catch (error) {
    handleSdkError(error);
  }
}
