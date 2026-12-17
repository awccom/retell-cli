import {
  validateHandoff,
  validateLlmHandoffs,
  validateTools,
} from "./escalation";

// Retell retires legacy request fields on 2027-01-31. Only visit known
// schema locations: arbitrary JSON in tools, metadata and variables is opaque.
type Body = Record<string, unknown>;
function object(value: unknown): value is Body {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function invalid(path: string, reason: string): never {
  const error = new Error(
    `${path}: ${reason}. Use model_config instead of legacy model fields.`,
  );
  error.name = "ValidationError";
  throw error;
}
function primary(model: unknown, high: unknown, ultra: unknown, path: string) {
  if (typeof model !== "string" || !model.trim())
    invalid(path, "Expected a non-empty model name");
  if (high === undefined && ultra === undefined) return { model };
  if (
    (high !== undefined && typeof high !== "boolean") ||
    (ultra !== undefined && typeof ultra !== "boolean") ||
    (high && ultra)
  )
    invalid(path, "Expected mutually exclusive boolean priority settings");
  return { model, tier: ultra ? "ultrafast" : high ? "fast" : "standard" };
}
function convert(body: Body, path: string, kind: "llm" | "flow" | "node") {
  const fields =
    kind === "llm"
      ? ["model", "s2s_model", "model_high_priority", "model_ultrafast"]
      : ["model_choice"];
  if (kind !== "node") fields.push("model_temperature", "backup_model");
  const keys = fields.filter((key) => Object.hasOwn(body, key));
  if (!keys.length) return;
  if ("model_config" in body)
    invalid(path, `Cannot combine ${keys.join(", ")} with model_config`);
  const config: Body = {};
  if (kind === "llm") {
    // Legacy exports can include null inactive selectors. Still validate a
    // null-only reset below: there is no primary model to map it to.
    const speech = body.s2s_model != null;
    const high = body.model_high_priority ?? undefined;
    const ultra = body.model_ultrafast ?? undefined;
    if (
      speech &&
      (body.model != null ||
        (high !== undefined && high !== false) ||
        (ultra !== undefined && ultra !== false) ||
        body.backup_model != null)
    )
      invalid(path, "Cannot combine s2s_model with text model settings");
    if (
      "s2s_model" in body ||
      "model" in body ||
      "model_high_priority" in body ||
      "model_ultrafast" in body
    ) {
      config.type = speech ? "s2s" : "cascading";
      config.primary = speech
        ? primary(body.s2s_model, undefined, undefined, path)
        : primary(body.model, high, ultra, path);
    }
  } else if ("model_choice" in body) {
    const choice = body.model_choice;
    if (kind === "node" && choice === null) {
      body.model_config = null;
      delete body.model_choice;
      return;
    }
    if (
      !object(choice) ||
      (choice.type !== undefined && choice.type !== "cascading") ||
      Object.keys(choice).some(
        (key) => !["model", "type", "high_priority", "ultrafast"].includes(key),
      )
    )
      invalid(
        path,
        "Unsupported model_choice; specify primary.model and primary.tier explicitly",
      );
    if (kind === "flow") config.type = "cascading";
    config.primary = primary(
      choice.model,
      choice.high_priority,
      choice.ultrafast,
      `${path}.model_choice`,
    );
  }
  if (keys.includes("model_temperature")) {
    // Cascading flows default to 0. Don't omit a reset on update or infer
    // a mode from a standalone null in a partial request.
    if (typeof body.model_temperature === "number")
      config.temperature = body.model_temperature;
    else if (
      kind === "flow" &&
      config.type === "cascading" &&
      body.model_temperature === null
    )
      config.temperature = 0;
    else invalid(path, "Expected numeric model_temperature");
  }
  if (keys.includes("backup_model") && config.type !== "s2s") {
    const backup = body.backup_model;
    if (typeof backup === "string")
      config.backup = primary(
        backup,
        undefined,
        undefined,
        `${path}.backup_model`,
      );
    else if (backup === null || object(backup)) config.backup = backup;
    else invalid(path, "Unsupported backup_model");
  }
  body.model_config = config;
  for (const key of keys) delete body[key];
}
export function migrateLlm(body: unknown, path = "--file") {
  if (!object(body)) return;
  validateLlmHandoffs(body, path);
  convert(body, path, "llm");
}
export function migrateNodes(body: unknown, path = "--file") {
  if (!object(body)) return;
  validateTools(body.tools, `${path}.tools`);
  if (Array.isArray(body.nodes))
    body.nodes.forEach((node, index) => {
      if (!object(node)) return;
      const nodePath = `${path}.nodes[${index}]`;
      validateHandoff(node, nodePath);
      if (node.type === "subagent")
        validateTools(node.tools, `${nodePath}.tools`);
      convert(node, nodePath, "node");
    });
}
export function migrateComponents(components: unknown, path = "--file") {
  if (Array.isArray(components))
    components.forEach((component, index) =>
      migrateNodes(component, `${path}.components[${index}]`),
    );
}
export function migrateFlow(body: unknown, path = "--file") {
  if (!object(body)) return;
  convert(body, path, "flow");
  migrateNodes(body, path);
  migrateComponents(body.components, path);
}
export function migrateOverride(body: unknown, path = "--agent-override") {
  if (!object(body)) return;
  migrateLlm(body.retell_llm, `${path}.retell_llm`);
  migrateFlow(body.conversation_flow, `${path}.conversation_flow`);
}
