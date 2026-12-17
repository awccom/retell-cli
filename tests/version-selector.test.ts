import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { version } from "../package.json";

// Keep the bundle one level below package.json, just like dist/index.js.
const cwd = mkdtempSync(resolve(".version-cli-"));
const cli = resolve(cwd, "index.js");
const log = resolve(cwd, "calls.jsonl");

beforeAll(async () => {
  writeFileSync(
    resolve(cwd, "body.json"),
    JSON.stringify({ general_prompt: "test" }),
  );
  await build({
    entryPoints: ["src/index.ts"],
    outfile: cli,
    bundle: true,
    platform: "node",
    target: "node22",
    packages: "external",
    plugins: [
      {
        name: "offline-client",
        setup(builder) {
          builder.onResolve({ filter: /\bretell-client$/ }, () => ({
            path: resolve("tests/fixtures/version-client.ts"),
          }));
        },
      },
    ],
  });
});
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

function run(...args: string[]) {
  writeFileSync(log, "");
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env: { HOME: cwd },
    encoding: "utf8",
    timeout: 5000,
  });
  const calls = readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return { ...result, calls };
}

it.each(["-v", "--version"])("prints the CLI version for %s", (flag) => {
  const result = run(flag);
  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe(version);
  expect(result.calls).toEqual([]);
});

const commands = [
  ["agents publish dummy", "agent.publish"],
  ["agent-publish dummy", "agent.publish"],
  ["agents delete-version dummy", "agent.deleteVersion"],
  ["llms get dummy", "llm.retrieve"],
  ["llms update dummy --file body.json", "llm.update"],
  ["chat-agents get dummy", "chatAgent.retrieve"],
  ["chat-agents publish dummy", "chatAgent.publish"],
  ["chat-agents delete-version dummy", "chatAgent.deleteVersion"],
  ["agents mcp-tools dummy --mcp-id server", "mcpTool.getMcpTools"],
  ["playground complete dummy --messages []", "playground.completion"],
];

it.each(commands)("%s dispatches the selected version", (command, method) => {
  const result = run(
    ...command.split(" "),
    "--version",
    "4",
    "--compact",
    "--json",
  );
  expect(result.status, result.stderr).toBe(0);
  // After multi-prompt retirement, update must check the same version before writing.
  if (method === "llm.update" && result.calls.length > 1) {
    expect(result.calls.slice(0, -1)).toEqual([
      ["llm.retrieve", "dummy", { version: 4 }],
    ]);
  }
  expect(
    method === "llm.update" ? result.calls.at(-1) : result.calls[0],
  ).toEqual([method, "dummy", expect.objectContaining({ version: 4 })]);
  expect(JSON.parse(result.stdout)).toBeTypeOf("object");
  expect(result.stdout.trim()).not.toContain("\n");
});

it("keeps an omitted selector distinct from an explicit version", () => {
  const result = run("--compact", "llms", "get", "dummy");
  expect(result.status).toBe(0);
  expect(result.calls).toEqual([["llm.retrieve", "dummy", {}]]);
});

it("keeps equals syntax and output flags before a subcommand", () => {
  const result = run("llms", "--compact", "get", "dummy", "--version=2");
  expect(result.calls).toEqual([["llm.retrieve", "dummy", { version: 2 }]]);
  expect(result.stdout.trim()).not.toContain("\n");
});

it.each(commands)(
  "%s rejects an invalid selector before dispatch",
  (command) => {
    const result = run(...command.split(" "), "--version", "1.5");
    expect(result.calls).toEqual([]);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stderr).error).toContain("--version");
  },
);

it.each([
  [],
  ["latest"],
  [""],
  ["-1"],
  ["0"],
  ["9007199254740993"],
  ["4", "--version=5"],
])(
  "does not fall back to the newest draft for a bad selector %s",
  (...values) => {
    const result = run("agents", "publish", "dummy", "--version", ...values);
    expect(result.calls).toEqual([]);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stderr).error).toContain("--version");
  },
);
