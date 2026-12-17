import { appendFileSync } from "node:fs";

// Record the SDK boundary, including any unexpected latest-version lookup.
function resource(name: string) {
  return new Proxy(
    {},
    {
      get: (_, method: string) => (id: string, params: unknown) => {
        appendFileSync(
          "calls.jsonl",
          JSON.stringify([`${name}.${method}`, id, params]) + "\n",
        );
        return { agent_id: id, asResponse: async () => ({}) };
      },
    },
  );
}

export function getRetellClient() {
  return {
    agent: resource("agent"),
    chatAgent: resource("chatAgent"),
    llm: resource("llm"),
    playground: resource("playground"),
    mcpTool: resource("mcpTool"),
  };
}
