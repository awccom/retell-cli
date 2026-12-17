import { readFileSync } from "fs";
import { beforeEach, it, expect, vi } from "vitest";
import { getRetellClient } from "../services/retell-client";
import { handleSdkError, outputJson } from "../services/output-formatter";
import { getAgentCommand } from "./agent/get";
import { agentInfoCommand } from "./agents/info";
import { getChatAgentCommand } from "./chat-agents/get";
import { updateAgentCommand } from "./agent/update";
import { createAgentCommand } from "./agents/create";
import { createChatAgentCommand } from "./chat-agents/create";
import { updateChatAgentCommand } from "./chat-agents/update";
vi.mock("fs", () => ({ existsSync: () => true, readFileSync: vi.fn() }));
vi.mock("../services/retell-client", () => ({
  getRetellClient: vi.fn(() => ({ agent: resource, chatAgent: resource })),
}));
vi.mock("../services/output-formatter", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/output-formatter")>()),
  outputJson: vi.fn(),
  handleSdkError: vi.fn(),
}));
const resource = {
  create: vi.fn().mockResolvedValue({}),
  update: vi.fn().mockResolvedValue({}),
  retrieve: vi.fn().mockResolvedValue({ agent_id: "a" }),
};
const file = "fixture.json";
function fixture(body: unknown) {
  vi.mocked(readFileSync).mockReturnValue(JSON.stringify(body));
}
beforeEach(() => vi.clearAllMocks());
it.each([getAgentCommand, agentInfoCommand, getChatAgentCommand])(
  "shows legacy disabled flags only in projection: %s",
  async (get) => {
    await get("a", { fields: "contact_memory_config" });
    expect(outputJson).toHaveBeenCalledWith({
      contact_memory_config: { enable_read: false, enable_update: false },
    });
    await get("a", {});
    expect(outputJson).toHaveBeenLastCalledWith({ agent_id: "a" });
    resource.retrieve.mockResolvedValueOnce({
      contact_memory_config: { enable_read: false, enable_update: true },
    });
    await get("a", { fields: "contact_memory_config.enable_update" });
    expect(outputJson).toHaveBeenLastCalledWith({
      contact_memory_config: { enable_update: true },
    });
  },
);
it.each([
  { enable_read: false },
  { enable_update: false },
  { enable_read: true },
  { enable_update: true },
  {},
])("sends only supplied flags %j", async (contact_memory_config) => {
  const body = { contact_memory_config };
  fixture(body);
  await updateAgentCommand("a", { file });
  await updateChatAgentCommand("a", { file });
  expect(resource.update.mock.calls).toStrictEqual([
    ["a", body],
    ["a", body],
  ]);
});
it.each([
  { agent_name: "test" },
  { contact_memory_config: { enable_read: false } },
])("does not insert create defaults %j", async (body) => {
  fixture(body);
  await createAgentCommand({ file, voice: "v" });
  await createChatAgentCommand({ file });
  expect(resource.create.mock.calls).toStrictEqual([[body], [body]]);
});
it.each([
  null,
  [],
  { enable_read: "false" },
  { enable_update: null },
  { enabled: true },
])(
  "rejects invalid config %j before dispatch",
  async (contact_memory_config) => {
    fixture({ contact_memory_config });
    await createAgentCommand({ file, voice: "v" });
    await createChatAgentCommand({ file });
    await updateAgentCommand("a", { file, dryRun: true });
    await updateChatAgentCommand("a", { file });
    expect(handleSdkError).toHaveBeenCalledTimes(4);
    expect(getRetellClient).not.toHaveBeenCalled();
  },
);
it("previews only changed requested flags", async () => {
  resource.retrieve.mockResolvedValueOnce({
    contact_memory_config: { enable_read: true, enable_update: true },
  });
  fixture({ contact_memory_config: { enable_update: false } });
  await updateAgentCommand("a", { file, dryRun: true });
  expect(outputJson).toHaveBeenCalledWith(
    expect.objectContaining({
      changes: {
        contact_memory_config: {
          current: { enable_update: true },
          new: { enable_update: false },
        },
      },
    }),
  );
  expect(resource.update).not.toHaveBeenCalled();
});
it.each([{}, { enable_read: false }])(
  "previews no change for legacy agent %j",
  async (contact_memory_config) => {
    fixture({ contact_memory_config });
    await updateAgentCommand("a", { file, dryRun: true });
    expect(outputJson).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: "No changes detected (values are identical)",
      }),
    );
  },
);
