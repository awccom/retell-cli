import { isRecord } from "./paginated-response";

/** Check handbook names and object shape without rewriting prompts or extensions. */
export function validateHandbookConfig(
  agent: unknown,
  channel: "voice" | "chat",
  path = "--file",
): void {
  if (!isRecord(agent) || agent.handbook_config === undefined) return;
  const config = agent.handbook_config;
  if (!isRecord(config)) {
    throwValidation(
      `${path}.handbook_config: expected a JSON object of handbook entries.`,
    );
  }

  for (const [key, value] of Object.entries(config)) {
    let name = key;
    if (key === "default_personality") name = "customer_support";
    if (key === "conversational_personality") name = "conversational";
    if (name === key && isRecord(value)) continue;

    let advice: string;
    if (name !== key && Object.hasOwn(config, name)) {
      advice = `"${name}" already exists. Compare both entries and keep the intended custom_prompt in one "${name}" object. Remove "${key}"; omit both to disable.`;
    } else if (value === false) {
      advice = `omit the entry to disable "${name}" instead of sending false.`;
    } else if (value === true) {
      advice = `use "${name}": {} instead of true.`;
    } else if (isRecord(value)) {
      advice = `rename the entry to "${name}" and keep its custom_prompt.`;
    } else {
      advice = `use an object such as "${name}": {} or "${name}": {"custom_prompt": "Your instructions"}, or omit the entry to disable it.`;
    }
    if (
      channel === "voice" &&
      key === "conversational_personality" &&
      value === true
    ) {
      advice +=
        ' To preserve colloquial rewriting, set "enable_colloquial_model": true alongside handbook_config.';
    }

    throwValidation(`${path}.handbook_config.${key}: ${advice}`);
  }
}

function throwValidation(message: string): never {
  const error = new Error(message);
  error.name = "ValidationError";
  throw error;
}
