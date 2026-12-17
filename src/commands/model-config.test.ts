import { readFileSync } from "fs";
import { beforeEach, it, expect, vi } from "vitest";
import { getRetellClient } from "../services/retell-client";
import { handleSdkError } from "../services/output-formatter";
import { createLlmCommand } from "./llms/create";
import { updateLlmCommand } from "./llms/update";
import { createFlowCommand } from "./flows/create";
import { updateFlowCommand } from "./flows/update";
import { createFlowComponentCommand } from "./flow-components/create";
import { updateFlowComponentCommand } from "./flow-components/update";
import { createPhoneCallCommand } from "./calls/create-phone";
import { createWebCallCommand } from "./calls/create-web";
import { createBatchCallCommand } from "./batch-calls/create";
vi.mock("fs", () => ({ existsSync: () => true, readFileSync: vi.fn() }));
vi.mock("../services/output-formatter");
vi.mock("../services/retell-client", () => ({
  getRetellClient: vi.fn(() => client),
}));
const send = vi.fn().mockResolvedValue({});
const resource = {
  create: send,
  update: send,
  retrieve: vi.fn().mockResolvedValue({}),
};
const client = {
  llm: resource,
  conversationFlow: resource,
  conversationFlowComponent: resource,
  call: { createPhoneCall: send, createWebCall: send },
  batchCall: { createBatchCall: send },
};
const file = "fixture.json";
function fixture(body: unknown) {
  vi.mocked(readFileSync).mockReturnValue(JSON.stringify(body));
}
function rejected(path: string) {
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "ValidationError",
      message: expect.stringContaining(path),
    }),
  );
  expect(getRetellClient).not.toHaveBeenCalled();
}
beforeEach(() => vi.clearAllMocks());
const model = "gpt-5.4-mini",
  speech = "gpt-realtime-2.1";
const s2s = { type: "s2s", primary: { model: speech } };
it("sends speech flags without text defaults", async () => {
  await createLlmCommand({ s2sModel: speech });
  expect(send).toHaveBeenCalledWith({ model_config: s2s });
});
it.each([
  { model, s2sModel: speech },
  { model: " " },
  { s2sModel: "" },
  { file, model },
])("rejects conflicting or empty flags %j", async (options) => {
  await createLlmCommand(options);
  rejected("--");
});
it.each([
  { model, s2s_model: speech },
  { model, model_config: s2s },
  { model_high_priority: true },
  { model: null },
  { s2s_model: null },
  { model_high_priority: null },
  { model_ultrafast: null },
  { model, model_temperature: null },
  { s2s_model: speech, model_high_priority: true },
  { s2s_model: speech, model_ultrafast: true },
  { s2s_model: speech, model_high_priority: 0 },
  { model: null, s2s_model: null, model_temperature: 0 },
  { model, model_high_priority: true, model_ultrafast: true },
  { s2s_model: speech, backup_model: model },
])("rejects ambiguous legacy files %j", async (body) => {
  fixture(body);
  await updateLlmCommand("id", { file });
  rejected("model_config");
});
it("migrates text with inactive speech and priority selectors", async () => {
  fixture({
    model,
    s2s_model: null,
    model_high_priority: null,
    model_ultrafast: null,
  });
  await createLlmCommand({ file });
  expect(send).toHaveBeenCalledWith({
    model_config: { type: "cascading", primary: { model } },
  });
});
it("migrates speech with inactive text settings", async () => {
  fixture({ model: null, s2s_model: speech, model_high_priority: null });
  await updateLlmCommand("id", { file });
  expect(send).toHaveBeenCalledWith("id", { model_config: s2s });
});
it("does not copy stray flow fields into a node config", async () => {
  fixture({
    nodes: [
      { model_choice: { model }, model_temperature: 0, backup_model: model },
    ],
  });
  await updateFlowCommand("id", { file });
  expect(send).toHaveBeenCalledWith("id", {
    nodes: [
      {
        model_config: { primary: { model } },
        model_temperature: 0,
        backup_model: model,
      },
    ],
  });
});
it("rejects a temperature reset without a known model mode", async () => {
  fixture({ model_temperature: null });
  await updateFlowCommand("id", { file });
  rejected("model_temperature");
});
it("migrates legacy text and preserves zero and tier", async () => {
  fixture({
    model,
    model_high_priority: true,
    model_temperature: 0,
    backup_model: "gpt-5.4",
  });
  await createLlmCommand({ file });
  expect(send).toHaveBeenCalledWith({
    model_config: {
      type: "cascading",
      primary: { model, tier: "fast" },
      temperature: 0,
      backup: { model: "gpt-5.4" },
    },
  });
});
it("updates the selected version with speech JSON", async () => {
  fixture({ s2s_model: speech });
  await updateLlmCommand("id", { file, version: "3" });
  expect(send).toHaveBeenCalledWith("id", { version: 3, model_config: s2s });
});
it.each([
  { general_prompt: "hello" },
  {
    model_config: {
      type: "duplex",
      backend: { model },
      primary: { model: speech },
      extra: false,
    },
  },
])("does not inject defaults or rewrite modern fields %j", async (body) => {
  fixture(body);
  await updateLlmCommand("id", { file });
  expect(send).toHaveBeenCalledWith("id", body);
});
const choice = { type: "cascading", model, high_priority: false };
const primary = { model, tier: "standard" };
const nodes = [{ model_choice: choice, metadata: { model } }];
const migrated = [{ model_config: { primary }, metadata: { model } }];
it.each(["create", "update"])(
  "migrates flow %s including embedded nodes",
  async (op) => {
    fixture({
      start_speaker: "agent",
      model_choice: choice,
      nodes,
      components: [{ nodes }],
    });
    const expected = {
      start_speaker: "agent",
      model_config: { type: "cascading", primary },
      nodes: migrated,
      components: [{ nodes: migrated }],
    };
    if (op === "create") {
      await createFlowCommand({ file });
      expect(send).toHaveBeenCalledWith(expected);
    } else {
      await updateFlowCommand("id", { file });
      expect(send).toHaveBeenCalledWith("id", expected);
    }
  },
);
it.each(["create", "update"])("migrates reusable component %s", async (op) => {
  fixture({ nodes });
  if (op === "create") {
    await createFlowComponentCommand({ file });
    expect(send).toHaveBeenCalledWith({ nodes: migrated });
  } else {
    await updateFlowComponentCommand("id", { file });
    expect(send).toHaveBeenCalledWith("id", { nodes: migrated });
  }
});
const override = {
  retell_llm: {
    model: null,
    s2s_model: speech,
    model_high_priority: false,
    model_ultrafast: false,
    backup_model: null,
  },
  conversation_flow: { model_choice: choice, model_temperature: null },
  agent: { metadata: { model } },
};
const modern = {
  retell_llm: { model_config: s2s },
  conversation_flow: {
    model_config: { type: "cascading", primary, temperature: 0 },
  },
  agent: override.agent,
};
it.each(["phone", "web"])("migrates %s overrides", async (kind) => {
  fixture(override);
  if (kind === "phone")
    await createPhoneCallCommand({
      fromNumber: "+1",
      toNumber: "+2",
      agentOverride: file,
    });
  else await createWebCallCommand({ agentId: "a", agentOverride: file });
  expect(send.mock.calls[0][0].agent_override).toStrictEqual(modern);
});
it("migrates batch overrides without touching unrelated tasks", async () => {
  fixture([{ metadata: { model } }, { agent_override: override }]);
  await createBatchCallCommand({ fromNumber: "+1", tasks: file });
  expect(send.mock.calls[0][0].tasks).toStrictEqual([
    { metadata: { model } },
    { agent_override: modern },
  ]);
});
it("identifies a nested conflict before sending the batch", async () => {
  fixture([
    {},
    { agent_override: { retell_llm: { model, model_config: s2s } } },
  ]);
  await createBatchCallCommand({ fromNumber: "+1", tasks: file });
  rejected("--tasks[1].agent_override.retell_llm");
});
