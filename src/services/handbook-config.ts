import { isRecord } from "./paginated-response";

/** Reject retired handbook inputs without rewriting prompts or channel settings. */
export function validateHandbookConfig(
  agent: unknown,
  channel: "voice" | "chat",
  path = "--file",
): void {
  if (!isRecord(agent) || !isRecord(agent.handbook_config)) return;

  for (const [key, value] of Object.entries(agent.handbook_config)) {
    let name = key;
    if (key === "default_personality") name = "customer_support";
    if (key === "conversational_personality") name = "conversational";
    if (name === key && typeof value !== "boolean") continue;

    let advice: string;
    if (value === false) {
      advice = `omit the entry to disable "${name}" instead of sending false.`;
    } else if (value === true) {
      advice = `use "${name}": {} instead of true.`;
      if (channel === "voice" && key === "conversational_personality") {
        advice +=
          ' To preserve colloquial rewriting, set "enable_colloquial_model": true alongside handbook_config.';
      }
    } else {
      advice = `rename the entry to "${name}" and keep its custom_prompt.`;
    }

    const error = new Error(`${path}.handbook_config.${key}: ${advice}`);
    error.name = "ValidationError";
    throw error;
  }
}
