import { z } from "zod";
import type { CallListParams } from "retell-sdk/resources/call";

// Mirror the v3 criteria, rejecting rather than stripping unknown keys.
const text = z.string().regex(/\S/);
const stringFilter = z.strictObject({
  type: z.literal("string"),
  op: z.enum(["eq", "ne", "sw", "ew", "co"]),
  value: text,
});
const booleanFilter = z.strictObject({
  type: z.literal("boolean"),
  op: z.literal("eq"),
  value: z.boolean(),
});
function oneOf<T extends z.ZodType<string>>(item: T) {
  return z.strictObject({
    type: z.literal("enum"),
    op: z.literal("in"),
    value: z.array(item).min(1),
  });
}
const numeric = z.strictObject({
  type: z.literal("number"),
  op: z.enum(["eq", "ne", "gt", "ge", "lt", "le"]),
  value: z.number(),
});
const range = z.strictObject({
  type: z.literal("range"),
  op: z.literal("bt"),
  value: z.tuple([z.number(), z.number()]).refine(([lo, hi]) => lo <= hi),
});
const measure = z.union([numeric, range]);
const key = { key: text };
const keyed = z
  .array(
    z.discriminatedUnion("type", [
      stringFilter.extend(key),
      booleanFilter.extend(key),
      oneOf(text).extend(key),
      numeric.extend(key),
      range.extend(key),
      z.strictObject({
        ...key,
        type: z.literal("present"),
        op: z.enum(["pr", "np"]),
      }),
    ]),
  )
  .min(1);
const nonempty = (v: object) => Object.keys(v).length > 0;
const criteria = z
  .strictObject({
    agent: z
      .array(
        z.strictObject({
          agent_id: text,
          version: z.array(z.int().nonnegative()).optional(),
        }),
      )
      .min(1),
    agent_tag: oneOf(text),
    batch_call_id: stringFilter,
    call_id: z.union([stringFilter, oneOf(text)]),
    call_status: oneOf(z.enum(["not_connected", "ongoing", "ended", "error"])),
    call_successful: booleanFilter,
    call_type: oneOf(z.enum(["web_call", "phone_call"])),
    combined_cost: measure,
    custom_analysis_data: keyed,
    custom_attributes: keyed,
    data_storage_setting: oneOf(
      z.enum(["everything", "everything_except_pii", "basic_attributes_only"]),
    ),
    direction: oneOf(z.enum(["inbound", "outbound"])),
    disconnection_reason: oneOf(
      z.enum([
        "user_hangup",
        "agent_hangup",
        "user_requested_dnc",
        "user_requested_callback",
        "call_transfer",
        "voicemail_reached",
        "ivr_reached",
        "inactivity",
        "max_duration_reached",
        "concurrency_limit_reached",
        "no_concurrency_fallback",
        "no_valid_payment",
        "credit_exhausted",
        "budget_reached",
        "scam_detected",
        "dial_busy",
        "dial_failed",
        "dial_no_answer",
        "invalid_destination",
        "telephony_provider_permission_denied",
        "telephony_provider_unavailable",
        "sip_routing_error",
        "marked_as_spam",
        "network_blocked",
        "user_declined",
        "error_llm_websocket_open",
        "error_llm_websocket_lost_connection",
        "error_llm_websocket_runtime",
        "error_llm_websocket_corrupt_payload",
        "error_no_audio_received",
        "error_asr",
        "error_retell",
        "error_unknown",
        "error_user_not_joined",
        "registered_call_timeout",
        "transfer_bridged",
        "transfer_cancelled",
        "manual_stopped",
        "call_take_over",
      ]),
    ),
    duration_ms: measure,
    dynamic_variables: keyed,
    e2e_latency_p50: measure,
    end_timestamp: measure,
    from_number: stringFilter,
    in_voicemail: booleanFilter,
    metadata: keyed,
    start_timestamp: measure,
    to_number: stringFilter,
    tool_calls: z
      .array(
        z
          .strictObject({
            latency_ms: measure,
            name: text,
            success: booleanFilter,
            type: text,
          })
          .partial()
          .refine(nonempty),
      )
      .min(1),
    user_sentiment: oneOf(
      z.enum(["Negative", "Positive", "Neutral", "Unknown"]),
    ),
  } satisfies Record<keyof CallListParams.FilterCriteria, z.ZodType>)
  .partial()
  .refine(nonempty);

export function parseCallCriteria(
  value: unknown,
): CallListParams.FilterCriteria {
  const result = criteria.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = [
    ...issue.path,
    ...(issue.code === "unrecognized_keys" ? issue.keys : []),
  ].join(".");
  const error = new Error(
    `Invalid --filter/--filter-file criteria${path ? ` at ${path}` : ""}. Use v3 list-calls criteria, e.g. {"agent":[{"agent_id":"agent_123"}]}`,
  );
  error.name = "ValidationError";
  throw error;
}
