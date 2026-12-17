import { z } from "zod";

const timestamp = z.union([
  z.strictObject({
    type: z.literal("number"),
    op: z.enum(["eq", "ne", "gt", "ge", "lt", "le"]),
    value: z.number(),
  }),
  z.strictObject({
    type: z.literal("range"),
    op: z.literal("bt"),
    value: z.tuple([z.number(), z.number()]).refine(([lo, hi]) => lo <= hi),
  }),
]);
const text = z.strictObject({
  type: z.literal("string"),
  op: z.enum(["eq", "ne", "sw", "ew", "co"]),
  value: z.string().min(1),
});
const bool = z.strictObject({
  type: z.literal("boolean"),
  op: z.literal("eq"),
  value: z.boolean(),
});
function oneOf<const T extends string[]>(values: T) {
  return z.strictObject({
    type: z.literal("enum"),
    op: z.literal("in"),
    value: z.array(z.enum(values)).min(1),
  });
}

export const campaignFilter = z
  .strictObject({
    created_timestamp: timestamp,
    status: oneOf([
      "draft",
      "launching",
      "scheduled",
      "running",
      "paused",
      "stopped",
      "completed",
    ]),
  })
  .partial();

export const enrollmentFilter = z
  .strictObject({
    campaign_contact_id: text,
    contact_id: text,
    current_node_id: text,
    phone_number: text,
    connected: bool,
    contacted: bool,
    created_timestamp: timestamp,
    stage: oneOf([
      "pending_validation",
      "enrolled",
      "enroll_failed",
      "in_progress",
      "completed",
      "stopped",
      "failed",
    ]),
    failed_reason: oneOf([
      "duplicated",
      "do_not_call",
      "federal_dnc",
      "area_code_not_subscribed",
      "state_dnc",
      "tcpa_litigator",
      "landline",
      "voip",
      "reassigned_number",
      "validation_timeout",
      "invalid_destination",
      "destination_not_allowed",
      "restricted_destination",
      "invalid_agent_type",
      "agent_audit_failed",
      "no_number_available",
      "agent_not_found",
    ]),
  })
  .partial();
