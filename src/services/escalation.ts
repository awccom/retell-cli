import { z } from "zod";
import { isRecord } from "./paginated-response";

const instruction = z.strictObject({
  type: z.enum(["prompt", "static_text"]),
  text: z.string().trim().min(1),
});

/** Check only explicit tool and node positions; do not rewrite the instruction. */
export function validateHandoff(item: unknown, path: string): void {
  if (!isRecord(item) || item.type !== "escalate_chat") return;
  if (!instruction.safeParse(item.handoff_message).success) {
    throw Object.assign(
      new Error(
        `${path}.handoff_message: escalate_chat requires an instruction with type prompt or static_text and non-empty text`,
      ),
      { name: "ValidationError" },
    );
  }
}

export function validateTools(tools: unknown, path: string): void {
  if (Array.isArray(tools))
    tools.forEach((tool, i) => validateHandoff(tool, `${path}[${i}]`));
}

export function validateLlmHandoffs(
  body: { general_tools?: unknown; states?: unknown },
  path = "llm",
): void {
  validateTools(body.general_tools, `${path}.general_tools`);
  if (Array.isArray(body.states))
    body.states.forEach((state, i) => {
      if (isRecord(state))
        validateTools(state.tools, `${path}.states[${i}].tools`);
    });
}
