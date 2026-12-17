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
import { addToolCommand } from "./tools/add";
import { updateToolCommand } from "./tools/update";
import { importToolsCommand } from "./tools/import";
import { removeToolCommand } from "./tools/remove";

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
};
const options = { file: "fixture.json" };
const tool = { type: "escalate_chat", name: "handoff" };
const node = { id: "node_1", type: "escalate_chat" };
const subagent = { id: "node_2", type: "subagent", tools: [tool] };
function fixture(body: unknown) {
  vi.mocked(readFileSync).mockReturnValue(JSON.stringify(body));
}
function rejected(path: string) {
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "ValidationError",
      message: expect.stringContaining(`${path}.handoff_message`),
    }),
  );
  expect(getRetellClient).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRetellClient).mockReset();
});
it.each([
  undefined,
  null,
  "transferring",
  {},
  { type: "prompt", text: " " },
  { type: "static_text", text: 1 },
  { type: "other", text: "hello" },
])("rejects invalid escalation instruction %j", async (handoff_message) => {
  fixture({ general_tools: [{ ...tool, handoff_message }] });
  await createLlmCommand(options);
  rejected("general_tools[0]");
});
it.each([
  [
    "states[0].tools[0]",
    { states: [{ tools: [tool] }] },
    () => updateLlmCommand("id", options),
  ],
  [
    "nodes[0]",
    { start_speaker: "agent", nodes: [node] },
    () => createFlowCommand(options),
  ],
  [
    "components[0].nodes[0].tools[0]",
    { components: [{ nodes: [subagent] }] },
    () => updateFlowCommand("id", options),
  ],
  [
    "nodes[0].tools[0]",
    { nodes: [subagent] },
    () => createFlowComponentCommand(options),
  ],
  [
    "nodes[0]",
    { nodes: [node] },
    () => updateFlowComponentCommand("id", options),
  ],
  ["--file", tool, () => addToolCommand("id", options)],
  ["--file", tool, () => updateToolCommand("id", "handoff", options)],
  [
    "tools.general[0]",
    { tools: { general: [tool] } },
    () => importToolsCommand("id", options),
  ],
  [
    "tools.states.hello[0]",
    { tools: { states: { hello: [tool] } } },
    () => importToolsCommand("id", options),
  ],
  [
    "tools.components.part[0]",
    { tools: { components: { part: [tool] } } },
    () => importToolsCommand("id", options),
  ],
] as const)(
  "rejects missing instructions at %s before dispatch",
  async (path, body, run) => {
    fixture(body);
    await run();
    rejected(path);
  },
);
it.each(["static_text", "prompt"])(
  "preserves %s instructions, unrelated tools, nodes and opaque JSON",
  async (type) => {
    const handoff_message = { type, text: " Please hold " };
    const tools = [
      { ...tool, handoff_message },
      { type: "end_call", name: "end" },
      {
        type: "custom",
        name: "lookup",
        parameters: { type: "object", properties: { opaque: tool } },
      },
    ];
    const llm = { general_tools: tools };
    fixture(llm);
    await createLlmCommand(options);
    expect(send).toHaveBeenCalledWith(llm);
    const flow = {
      nodes: [
        { ...node, handoff_message },
        { ...subagent, tools },
        { type: "conversation", metadata: node },
      ],
    };
    fixture(flow);
    await updateFlowCommand("id", options);
    expect(send).toHaveBeenCalledWith("id", flow);
    expect(handleSdkError).not.toHaveBeenCalled();
  },
);
it("validates the final tools array but permits removing an invalid escalation", async () => {
  const other = { type: "end_call", name: "end" };
  vi.mocked(getRetellClient).mockReturnValue({
    agent: {
      retrieve: vi.fn().mockResolvedValue({
        response_engine: { type: "retell-llm", llm_id: "llm_1" },
      }),
    },
    llm: {
      retrieve: vi
        .fn()
        .mockResolvedValue({ llm_id: "llm_1", general_tools: [other, tool] }),
      update: send,
    },
  } as unknown as ReturnType<typeof getRetellClient>);
  await removeToolCommand("agent_1", "end", {});
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining("general_tools[0].handoff_message"),
    }),
  );
  expect(send).not.toHaveBeenCalled();
  await removeToolCommand("agent_1", "handoff", {});
  expect(send).toHaveBeenCalledExactlyOnceWith("llm_1", {
    general_tools: [other],
  });
});
