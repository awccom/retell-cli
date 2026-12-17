import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { addToolCommand } from "./add";
import { importToolsCommand } from "./import";
import { removeToolCommand } from "./remove";
import { updateToolCommand } from "./update";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter");

const tool = { type: "end_call", name: "end" };
const state = {
  name: "hello",
  state_prompt: "Hi",
  tools: [tool],
  edges: [{ destination_state_name: "hello", description: "repeat" }],
};
const update = vi.fn();
let dir: string;
let file: string;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-02-01T00:00:00Z"));
  dir = mkdtempSync(join(tmpdir(), "retell-tools-"));
  file = join(dir, "tool.json");
  vi.mocked(getRetellClient).mockReturnValue({
    agent: {
      retrieve: vi.fn().mockResolvedValue({
        response_engine: { type: "retell-llm", llm_id: "llm_1" },
      }),
    },
    llm: {
      retrieve: vi.fn().mockResolvedValue({ llm_id: "llm_1", states: [state] }),
      update,
    },
  } as unknown as ReturnType<typeof getRetellClient>);
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

const imported = { ...tool, name: "another" };
const input = { tools: { states: { hello: [imported] } } };
it.each([
  ["add", imported, () => addToolCommand("agent_1", { file, state: "hello" })],
  [
    "update",
    tool,
    () => updateToolCommand("agent_1", "end", { file, state: "hello" }),
  ],
  [
    "remove",
    tool,
    () => removeToolCommand("agent_1", "end", { state: "hello" }),
  ],
  ["import", input, () => importToolsCommand("agent_1", { file })],
] as const)(
  "refuses tools %s on retired multi-prompt engines",
  async (_, body, run) => {
    writeFileSync(file, JSON.stringify(body));
    await run();
    expect(update).not.toHaveBeenCalled();
    expect(outputJson).not.toHaveBeenCalled();
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/conversation flow/i),
      }),
    );
  },
);

it("still imports state tools without losing transition data during migration", async () => {
  vi.setSystemTime(new Date("2026-12-16T00:00:00Z"));
  writeFileSync(file, JSON.stringify(input));
  await importToolsCommand("agent_1", { file });
  expect(update).toHaveBeenCalledWith(
    "llm_1",
    expect.objectContaining({
      states: [{ ...state, tools: [tool, imported] }],
    }),
  );
});
