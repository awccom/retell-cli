// https://docs.retellai.com/deprecation-notice/2026/12-15_multi_prompt_agents
type StateFields = {
  states?: unknown[] | null;
  starting_state?: string | null;
};

// Single-prompt exports can contain null fields or an empty state list.
export function hasMultiPromptFields(llm: StateFields): boolean {
  return (
    (llm.states != null &&
      (!Array.isArray(llm.states) || llm.states.length > 0)) ||
    llm.starting_state != null
  );
}

export function multiPromptEditingEnded(): boolean {
  return Date.now() >= Date.UTC(2027, 1, 1);
}

export function assertSinglePrompt(body: StateFields, hint = ""): void {
  if (hasMultiPromptFields(body)) {
    throw Object.assign(
      new Error(
        `Retell ended multi-prompt creation on 2026-12-15. You cannot import states or starting_state or add the first state to a single prompt. Use a conversation flow instead (retell flows create --help).${hint}`,
      ),
      { name: "ValidationError" },
    );
  }
}

export function assertLlmEditAllowed(
  current: StateFields,
  changes: StateFields = {},
  hint = "",
): void {
  if (multiPromptEditingEnded() && hasMultiPromptFields(current)) {
    throw Object.assign(
      new Error(
        `Retell ended multi-prompt editing on 2027-02-01. Open the converted conversation flow in the dashboard and review its tools and transitions.${hint}`,
      ),
      { name: "ValidationError" },
    );
  }
  if (!current.states?.length) assertSinglePrompt(changes, hint);
}
