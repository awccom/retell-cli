import Retell from "retell-sdk";
import { beforeEach, it, expect, vi } from "vitest";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { recordChatMessageCommand } from "./record-message";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter");
const request = vi.fn<typeof fetch>();
const options = {
  chatId: "chat_fixture",
  role: "transfer_target",
  message: " Exact message ",
  idempotencyKey: " key_1 ",
};
const chat = {
  chat_id: options.chatId,
  chat_type: "api_chat",
  chat_status: "ongoing",
  is_escalated: true,
};
const receipt = { message_id: "msg_fixture", created_timestamp: 100 };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getRetellClient).mockReturnValue(
    new Retell({ apiKey: "fixture", fetch: request, maxRetries: 2 }),
  );
});
function requests() {
  return request.mock.calls.map(([url, init]) => [
    init?.method,
    new URL(String(url)).pathname,
  ]);
}
it.each(["user", "transfer_target"])(
  "checks the API chat before recording %s without completion or delivery",
  async (role) => {
    request
      .mockResolvedValueOnce(Response.json(chat))
      .mockResolvedValueOnce(Response.json(receipt));
    await recordChatMessageCommand({ ...options, role });
    expect(requests()).toEqual([
      ["GET", "/get-chat/chat_fixture"],
      ["POST", "/record-chat-message/chat_fixture"],
    ]);
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
      role,
      message: options.message,
      idempotency_key: options.idempotencyKey,
    });
    expect(outputJson).toHaveBeenCalledExactlyOnceWith(receipt);
  },
);
it.each([
  { chat_type: "sms_chat" },
  { chat_type: "unknown" },
  { chat_type: undefined },
  { chat_id: "other" },
  { chat_id: undefined },
  { is_escalated: false },
  { is_escalated: "true" },
  { is_escalated: undefined },
  { chat_status: "ended" },
  { chat_status: "error" },
  { chat_status: undefined },
])("never sends or records after unsafe retrieval %j", async (change) => {
  request.mockResolvedValueOnce(Response.json({ ...chat, ...change }));
  await recordChatMessageCommand(options);
  expect(requests()).toEqual([["GET", "/get-chat/chat_fixture"]]);
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({ name: "ValidationError" }),
  );
  expect(outputJson).not.toHaveBeenCalled();
});
it("stops at a failed preflight", async () => {
  request.mockResolvedValueOnce(Response.json({}, { status: 403 }));
  await recordChatMessageCommand(options);
  expect(requests()).toEqual([["GET", "/get-chat/chat_fixture"]]);
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({ status: 403 }),
  );
});
it("does not retry a failed record or attempt delivery", async () => {
  request
    .mockResolvedValueOnce(Response.json(chat))
    .mockImplementation(async () => Response.json({}, { status: 500 }));
  await recordChatMessageCommand(options);
  expect(requests()).toEqual([
    ["GET", "/get-chat/chat_fixture"],
    ["POST", "/record-chat-message/chat_fixture"],
  ]);
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({ status: 500 }),
  );
  expect(outputJson).not.toHaveBeenCalled();
});
it.each([
  { chatId: "" },
  { chatId: "../unsafe" },
  { role: "agent" },
  { role: "" },
  { message: "  " },
  { idempotencyKey: "" },
  { idempotencyKey: "   " },
])("rejects invalid input before lookup %j", async (change) => {
  await recordChatMessageCommand({ ...options, ...change });
  expect(getRetellClient).not.toHaveBeenCalled();
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({ name: "ValidationError" }),
  );
});
