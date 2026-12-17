import { readFileSync } from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRetellClient } from "../services/retell-client";
import { handleSdkError, outputJson } from "../services/output-formatter";
import { updateAgentCommand } from "./agent/update";
import { createAgentCommand } from "./agents/create";
import { createBatchCallCommand } from "./batch-calls/create";
import { createPhoneCallCommand } from "./calls/create-phone";
import { createWebCallCommand } from "./calls/create-web";
import { createChatAgentCommand } from "./chat-agents/create";
import { updateChatAgentCommand } from "./chat-agents/update";

vi.mock("fs", () => ({ existsSync: () => true, readFileSync: vi.fn() }));
vi.mock("../services/output-formatter");
vi.mock("../services/retell-client", () => ({
  getRetellClient: vi.fn(() => client),
}));

const client = {
  agent: {
    create: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
    retrieve: vi.fn().mockResolvedValue({}),
  },
  chatAgent: { create: vi.fn(), update: vi.fn() },
  call: { createPhoneCall: vi.fn(), createWebCall: vi.fn() },
  batchCall: { createBatchCall: vi.fn() },
};
const file = "fixture.json";
const current = {
  customer_support: { custom_prompt: "Keep this wording." },
  conversational: {},
  speech_normalization: { custom_prompt: "" },
  future_handbook: { custom_prompt: null, extra: false },
};
const voice = { handbook_config: current, enable_colloquial_model: false };

function fixture(body: unknown) {
  vi.mocked(readFileSync).mockReturnValue(JSON.stringify(body));
}

function expectRejected(path: string, ...hints: string[]) {
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "ValidationError",
      message: expect.stringContaining(path),
    }),
  );
  const [error] = vi.mocked(handleSdkError).mock.calls[0];
  const { message } = error as Error;
  for (const hint of hints) expect(message).toContain(hint);
  expect(getRetellClient).not.toHaveBeenCalled();
  expect(outputJson).not.toHaveBeenCalled();
  return message;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe.each([
  {
    name: "agents create",
    run: () => createAgentCommand({ file, voice: "v" }),
    send: client.agent.create,
    chat: false,
  },
  {
    name: "agent update",
    run: () => updateAgentCommand("a", { file }),
    send: client.agent.update,
    chat: false,
  },
  {
    name: "chat-agents create",
    run: () => createChatAgentCommand({ file }),
    send: client.chatAgent.create,
    chat: true,
  },
  {
    name: "chat-agents update",
    run: () => updateChatAgentCommand("a", { file }),
    send: client.chatAgent.update,
    chat: true,
  },
])("$name handbook_config", ({ run, send, chat }) => {
  it("rejects a boolean even after valid entries", async () => {
    fixture({ handbook_config: { ...current, another_handbook: false } });
    await run();
    expectRejected("handbook_config.another_handbook", "omit");
  });

  it("rejects a renamed toggle with channel-specific advice", async () => {
    fixture({ handbook_config: { conversational_personality: true } });
    await run();
    const message = expectRejected(
      "handbook_config.conversational_personality",
      '"conversational": {}',
    );
    if (chat) expect(message).not.toContain("enable_colloquial_model");
    else expect(message).toContain('"enable_colloquial_model": true');
  });

  it("rejects even an object under an old name without echoing its prompt", async () => {
    fixture({
      handbook_config: { default_personality: { custom_prompt: "private" } },
    });
    await run();
    const message = expectRejected(
      "handbook_config.default_personality",
      "customer_support",
    );
    expect(message).not.toContain("private");
  });

  it.each([true, false])(
    "preserves the submitted body (handbooks supplied: %s)",
    async (include) => {
      const body = {
        agent_name: "Example",
        response_engine: { type: "retell-llm", llm_id: "llm" },
        ...(!chat && { voice_id: "v", enable_colloquial_model: false }),
        ...(include && { handbook_config: current }),
      };
      fixture(body);
      await run();
      expect(send.mock.calls[0].at(-1)).toStrictEqual(body);
      expect(handleSdkError).not.toHaveBeenCalled();
    },
  );
});

it("warns against overwriting an existing prompt when both names are present", async () => {
  fixture({
    handbook_config: {
      default_personality: { custom_prompt: "old wording" },
      customer_support: { custom_prompt: "new wording" },
    },
  });
  await updateChatAgentCommand("a", { file });
  const message = expectRejected(
    "handbook_config.default_personality",
    '"customer_support" already exists',
    "custom_prompt",
  );
  expect(message).not.toMatch(/rename|wording|enable_colloquial_model/);
});

it("keeps voice rewriting advice without suggesting a duplicate conversational key", async () => {
  fixture({
    handbook_config: {
      conversational: { custom_prompt: null },
      conversational_personality: true,
    },
  });
  await updateAgentCommand("a", { file });
  const message = expectRejected(
    "handbook_config.conversational_personality",
    '"conversational" already exists',
    '"enable_colloquial_model": true',
  );
  expect(message).not.toContain('"conversational": {}');
});

it.each([[null], ["private"], [1], [[]]])(
  "rejects malformed handbook entry %j before preview",
  async (value) => {
    fixture({ handbook_config: { customer_support: value } });
    await updateAgentCommand("a", { file, dryRun: true });
    const message = expectRejected(
      "handbook_config.customer_support",
      "object",
      "omit",
    );
    expect(message).not.toContain("private");
  },
);

it("gives object guidance instead of just renaming a malformed legacy entry", async () => {
  fixture({ agent: { handbook_config: { default_personality: null } } });
  await createWebCallCommand({ agentId: "a", agentOverride: file });
  expectRejected(
    "agent.handbook_config.default_personality",
    "customer_support",
    "object",
  );
});

it.each([[null], [false], [[]]])(
  "rejects a non-object handbook_config %j",
  async (value) => {
    fixture({ handbook_config: value });
    await updateAgentCommand("a", { file });
    expectRejected("--file.handbook_config", "object");
  },
);

it("previews the exact handbook replacement without updating the agent", async () => {
  fixture(voice);
  await updateAgentCommand("a", { file, dryRun: true });
  expect(outputJson).toHaveBeenCalledWith(
    expect.objectContaining({
      changes: {
        handbook_config: { current: undefined, new: current },
        enable_colloquial_model: { current: undefined, new: false },
      },
    }),
  );
  expect(client.agent.update).not.toHaveBeenCalled();
});

it("rejects false before agent update --dry-run retrieves the current agent", async () => {
  fixture({ handbook_config: { speech_normalization: false } });
  await updateAgentCommand("a", { file, dryRun: true });
  expectRejected("handbook_config.speech_normalization", "omit");
  expect(client.agent.retrieve).not.toHaveBeenCalled();
});

describe.each([
  {
    name: "create-phone",
    run: () =>
      createPhoneCallCommand({
        fromNumber: "+1",
        toNumber: "+2",
        agentOverride: file,
      }),
    send: client.call.createPhoneCall,
  },
  {
    name: "create-web",
    run: () => createWebCallCommand({ agentId: "a", agentOverride: file }),
    send: client.call.createWebCall,
  },
])("calls $name --agent-override", ({ run, send }) => {
  it("checks the agent in the override file", async () => {
    fixture({ agent: { handbook_config: { speech_normalization: true } } });
    await run();
    expectRejected("agent.handbook_config.speech_normalization", "{}");
  });

  it("preserves the override and ignores unrelated fields", async () => {
    const override = {
      agent: voice,
      retell_llm: { handbook_config: { other: false } },
    };
    fixture(override);
    await run();
    expect(send.mock.calls[0][0].agent_override).toStrictEqual(override);
  });
});

it("identifies the offending batch task before submitting any calls", async () => {
  fixture([
    { to_number: "+2" },
    {
      to_number: "+3",
      agent_override: {
        agent: { handbook_config: { conversational_personality: {} } },
      },
    },
  ]);
  await createBatchCallCommand({ fromNumber: "+1", tasks: file });
  expectRejected(
    "tasks[1].agent_override.agent.handbook_config.conversational_personality",
    '"conversational"',
  );
});

it("passes through batch overrides with current and omitted handbooks", async () => {
  const tasks = [
    { to_number: "+2", metadata: { handbook_config: { other: false } } },
    { to_number: "+3", agent_override: { agent: voice } },
  ];
  fixture(tasks);
  await createBatchCallCommand({ fromNumber: "+1", tasks: file });
  expect(client.batchCall.createBatchCall).toHaveBeenCalledWith({
    from_number: "+1",
    tasks,
  });
});
