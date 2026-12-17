import { z } from "zod";

const memory = z.strictObject({
  enable_read: z.boolean().optional(),
  enable_update: z.boolean().optional(),
});
type Config = z.infer<typeof memory>;
type ExistingAgent = { contact_memory_config?: Config };

// Never materialize defaults in a request, even for an empty patch.
export function validateContactMemory(body: unknown): Config | undefined {
  if (!body || typeof body !== "object" || !("contact_memory_config" in body))
    return;
  const result = memory.safeParse(body.contact_memory_config);
  if (result.success) return result.data;
  const error = new Error(
    "--file.contact_memory_config must be an object with only boolean enable_read and/or enable_update. Use false to disable, not null.",
  );
  error.name = "ValidationError";
  throw error;
}

// Only existing agents with no config are known to have both flags off.
export function forInspection<T extends ExistingAgent>(agent: T) {
  return agent.contact_memory_config === undefined
    ? {
        ...agent,
        contact_memory_config: { enable_read: false, enable_update: false },
      }
    : agent;
}

export function previewMemory(agent: ExistingAgent, patch: Config) {
  const existing = forInspection(agent).contact_memory_config;
  const current: Config = {};
  const next: Config = {};
  for (const flag of ["enable_read", "enable_update"] as const) {
    if (patch[flag] === undefined || patch[flag] === existing?.[flag]) continue;
    current[flag] = existing?.[flag];
    next[flag] = patch[flag];
  }
  return Object.keys(next).length ? { current, new: next } : undefined;
}
