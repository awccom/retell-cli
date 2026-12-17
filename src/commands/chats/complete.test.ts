import Retell from "retell-sdk";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { chatCompleteCommand } from "./complete";
import * as retellClient from "../../services/retell-client";
import * as outputFormatter from "../../services/output-formatter";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter", async () => {
  const actual = await vi.importActual("../../services/output-formatter");
  return {
    ...actual,
    outputJson: vi.fn(),
    handleSdkError: vi.fn(),
  };
});

describe("chatCompleteCommand", () => {
  let mockClient: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = {
      chat: {
        createChatCompletion: vi
          .fn()
          .mockResolvedValue({ chat_id: "chat_1", messages: [] }),
      },
    };
    vi.mocked(retellClient.getRetellClient).mockReturnValue(mockClient);
  });

  it("completes a chat with chat-id and content", async () => {
    await chatCompleteCommand({ chatId: "chat_1", content: "Hi" });
    expect(mockClient.chat.createChatCompletion).toHaveBeenCalledWith({
      chat_id: "chat_1",
      content: "Hi",
    });
  });

  it.each(["", "a".repeat(257)])(
    "rejects invalid key length before sending (%#)",
    async (idempotencyKey) => {
      await chatCompleteCommand({
        chatId: "chat_1",
        content: "Hi",
        idempotencyKey,
      });
      expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
        expect.objectContaining({ name: "ValidationError" }),
      );
      expect(mockClient.chat.createChatCompletion).not.toHaveBeenCalled();
    },
  );

  it("accepts both length boundaries and does not invent or reuse a key on later messages", async () => {
    const message = { chatId: "chat_1", content: "Hi" };
    const body = { chat_id: "chat_1", content: "Hi" };
    const longKey = "😃".repeat(256);
    await chatCompleteCommand({ ...message, idempotencyKey: "x" });
    await chatCompleteCommand({ ...message, idempotencyKey: longKey });
    await chatCompleteCommand(message);
    await chatCompleteCommand({ ...message, content: "Bye" });
    expect(mockClient.chat.createChatCompletion.mock.calls).toStrictEqual([
      [{ ...body, idempotency_key: "x" }],
      [{ ...body, idempotency_key: longKey }],
      [body],
      [{ ...body, content: "Bye" }],
    ]);
  });

  it("preserves the exact key across an SDK retry and a caller retry, without caching replies", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({}, { status: 500, headers: { "retry-after-ms": "1" } }),
      )
      .mockResolvedValueOnce(
        Response.json({ messages: [{ content: "First" }], extra: true }),
      )
      .mockResolvedValueOnce(
        Response.json({ messages: [{ content: "Second" }], extra: true }),
      );
    vi.mocked(retellClient.getRetellClient).mockReturnValue(
      new Retell({ apiKey: "fixture", fetch: request, maxRetries: 1 }),
    );
    const options = {
      chatId: "chat_1",
      content: "Hi",
      idempotencyKey: "  Key-01 +/=  ",
      fields: "messages",
    };
    await chatCompleteCommand(options);
    await chatCompleteCommand(options);
    expect(request).toHaveBeenCalledTimes(3);
    for (const [, init] of request.mock.calls) {
      expect(JSON.parse(String(init?.body))).toEqual({
        chat_id: "chat_1",
        content: "Hi",
        idempotency_key: options.idempotencyKey,
      });
    }
    expect(vi.mocked(outputFormatter.outputJson).mock.calls).toEqual([
      [{ messages: [{ content: "First" }] }],
      [{ messages: [{ content: "Second" }] }],
    ]);
  });

  it("routes SDK errors through handleSdkError", async () => {
    mockClient.chat.createChatCompletion.mockRejectedValue(new Error("api"));
    await chatCompleteCommand({ chatId: "chat_1", content: "Hi" });
    expect(outputFormatter.handleSdkError).toHaveBeenCalled();
  });

  it("rejects empty-string --chat-id", async () => {
    await chatCompleteCommand({ chatId: "", content: "Hi" });
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
    expect(mockClient.chat.createChatCompletion).not.toHaveBeenCalled();
  });

  it("rejects empty-string --content", async () => {
    await chatCompleteCommand({ chatId: "chat_1", content: "" });
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
    expect(mockClient.chat.createChatCompletion).not.toHaveBeenCalled();
  });
});
