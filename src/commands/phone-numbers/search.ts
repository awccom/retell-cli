import type { PhoneNumberSearchParams } from "retell-sdk/resources/phone-number";
import { z } from "zod";
import { requireNonEmpty } from "../../services/flag-guards";
import {
  loadListFilter,
  type ListFilterOptions,
} from "../../services/list-filter";
import { handleSdkError } from "../../services/output-formatter";
import { getRetellClient } from "../../services/retell-client";
import { outputPhoneNumberPage, type ListPhoneNumbersOptions } from "./list";

interface SearchOptions extends ListPhoneNumbersOptions, ListFilterOptions {
  query?: string;
}

const text = z.string().regex(/\S/);
const agents = z
  .array(
    z.strictObject({
      agent_id: text,
      version: z.array(z.int().nonnegative()).min(1).optional(),
    }),
  )
  .min(1);
const enabled = z.strictObject({
  type: z.literal("boolean"),
  op: z.literal("eq"),
  value: z.literal(true),
});
function oneOf<T extends z.ZodType<string>>(item: T) {
  return z.strictObject({
    type: z.literal("enum"),
    op: z.literal("in"),
    value: z.array(item).min(1),
  });
}
const criteria = z
  .strictObject({
    query: text,
    inbound_agents: agents,
    outbound_agents: agents,
    inbound_agent_tags: oneOf(text),
    outbound_agent_tags: oneOf(text),
    branded_call: enabled,
    sms: enabled,
    verified_number: enabled,
    phone_number_type: oneOf(
      z.enum(["retell-twilio", "retell-telnyx", "retell-bandwidth", "custom"]),
    ),
    spam_status: oneOf(z.enum(["clean", "spam", "unknown", "not_enrolled"])),
  } satisfies Record<keyof PhoneNumberSearchParams.FilterCriteria, z.ZodType>)
  .partial();

function invalid(message: string): never {
  const error = new Error(message);
  error.name = "ValidationError";
  throw error;
}

/** Search one page of owned numbers. Never silently widen an invalid filter. */
export async function searchPhoneNumbersCommand(
  options: SearchOptions,
): Promise<void> {
  try {
    if (options.filter !== undefined)
      requireNonEmpty(options.filter, "--filter");
    const filter = loadListFilter(options) ?? {};
    if (options.query !== undefined) {
      if ("query" in filter)
        invalid("Specify query in --filter or --query, not both");
      filter.query = requireNonEmpty(options.query, "--query");
    }
    const parsed = criteria.safeParse(filter);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      invalid(
        `Invalid phone number filter at ${issue.path.join(".") || "root"}: ${issue.message}`,
      );
    }
    if (!Object.keys(parsed.data).length)
      invalid(
        "Provide --query, --filter or --filter-file; use list for all numbers",
      );
    const params: PhoneNumberSearchParams = { filter_criteria: parsed.data };
    if (options.limit !== undefined) {
      if (
        !/^\d+$/.test(options.limit) ||
        Number(options.limit) < 1 ||
        Number(options.limit) > 1000
      ) {
        invalid("--limit must be an integer from 1 to 1000");
      }
      params.limit = Number(options.limit);
    }
    if (options.sortOrder !== undefined) {
      if (
        options.sortOrder !== "ascending" &&
        options.sortOrder !== "descending"
      ) {
        invalid("--sort-order must be ascending or descending");
      }
      params.sort_order = options.sortOrder;
    }
    if (options.paginationKey !== undefined) {
      params.pagination_key = requireNonEmpty(
        options.paginationKey,
        "--pagination-key",
      );
    }
    const response = await getRetellClient().phoneNumber.search(params);
    outputPhoneNumberPage(response, options.fields);
  } catch (error) {
    handleSdkError(error);
  }
}
