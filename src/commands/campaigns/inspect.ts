import type { Command } from "commander";
import { z } from "zod";
import { getRetellClient } from "../../services/retell-client";
import {
  handleSdkError,
  outputJson,
  filterFields,
} from "../../services/output-formatter";
import {
  loadListFilter,
  type ListFilterOptions,
} from "../../services/list-filter";
import { parsePositiveIntegerFlag } from "../../services/numeric-flag";
import { requireNonEmpty } from "../../services/flag-guards";
import { campaignFilter, enrollmentFilter } from "./filters";

interface ListOptions extends ListFilterOptions {
  limit?: string;
  paginationKey?: string;
  sortOrder?: string;
  searchQuery?: string;
  fields?: string;
}
function invalid(message: string): never {
  throw Object.assign(new Error(message), { name: "ValidationError" });
}
function checkId(value: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(value))
    invalid("Expected a campaign or enrollment ID");
}
function checkFields(fields?: string) {
  if (fields?.split(",").some((field) => !field.trim()))
    invalid("--fields requires non-empty comma-separated names");
}
function project(data: unknown, fields?: string) {
  return fields === undefined
    ? data
    : filterFields(
        data,
        fields.split(",").map((f) => f.trim()),
      );
}

function listParams<T, const S extends string[]>(
  options: ListOptions,
  schema: z.ZodType<T>,
  sortOrders: S,
) {
  checkFields(options.fields);
  if (options.filter !== undefined) requireNonEmpty(options.filter, "--filter");
  const filter = schema.optional().safeParse(loadListFilter(options));
  if (!filter.success)
    invalid(
      `Invalid campaign filter at ${filter.error.issues[0]?.path.join(".") || "--filter"}: ${filter.error.issues[0]?.message}`,
    );
  const sort = z.enum(sortOrders).optional().safeParse(options.sortOrder);
  if (!sort.success) invalid(`--sort-order must be ${sortOrders.join(" or ")}`);
  return {
    limit:
      options.limit === undefined
        ? undefined
        : parsePositiveIntegerFlag(options.limit, "--limit"),
    pagination_key:
      options.paginationKey === undefined
        ? undefined
        : requireNonEmpty(options.paginationKey, "--pagination-key"),
    sort_order: sort.data,
    filter_criteria: filter.data,
  };
}

async function listCampaigns(options: ListOptions) {
  try {
    const params = listParams(options, campaignFilter, [
      "ascending",
      "descending",
    ]);
    const search_query =
      options.searchQuery === undefined
        ? undefined
        : requireNonEmpty(options.searchQuery, "--search-query");
    const page = await getRetellClient().campaign.list({
      ...params,
      search_query,
    });
    outputJson({ ...page, items: project(page.items, options.fields) });
  } catch (error) {
    handleSdkError(error);
  }
}
async function listEnrollments(id: string, options: ListOptions) {
  try {
    checkId(id);
    const params = listParams(options, enrollmentFilter, ["asc", "desc"]);
    const page = await getRetellClient().campaignContact.list(id, params);
    outputJson({ ...page, items: project(page.items, options.fields) });
  } catch (error) {
    handleSdkError(error);
  }
}
async function getCampaign(id: string, fields?: string) {
  try {
    checkId(id);
    checkFields(fields);
    outputJson(project(await getRetellClient().campaign.get(id), fields));
  } catch (error) {
    handleSdkError(error);
  }
}
async function getEnrollment(id: string, enrollment: string, fields?: string) {
  try {
    checkId(id);
    checkId(enrollment);
    checkFields(fields);
    const data = await getRetellClient().campaignContact.get(enrollment, {
      campaign_id: id,
    });
    outputJson(project(data, fields));
  } catch (error) {
    handleSdkError(error);
  }
}

function listFlags(cmd: Command) {
  return cmd
    .option("--limit <number>", "Positive page size")
    .option("--pagination-key <key>", "Cursor from the previous response")
    .option("--filter <json>", "Typed filter criteria (JSON or @file)")
    .option("--filter-file <path>", "Read filter criteria from a JSON file")
    .option("--fields <fields>", "Comma-separated item fields");
}

/** Only list and get SDK methods are used, including for status views. */
export function registerCampaignCommands(program: Command): void {
  const campaigns = program
    .command("campaigns")
    .description(
      "Inspect dialer campaigns and sequences (read-only, not batch calls)",
    );
  listFlags(
    campaigns
      .command("list")
      .description("List campaigns by status or creation time"),
  )
    .option("--search-query <text>", "Case-sensitive name or ID substring")
    .option("--sort-order <order>", "ascending or descending")
    .action(listCampaigns);
  campaigns
    .command("get <campaign_id>")
    .description("Read a campaign and its sequence")
    .option("--fields <fields>", "Comma-separated fields")
    .action((id, options) => getCampaign(id, options.fields));
  campaigns
    .command("status <campaign_id>")
    .description("Display campaign ID and status from the full record")
    .action((id) => getCampaign(id, "campaign_id,status"));
  const contacts = program
    .command("campaign-contacts")
    .description(
      "Inspect enrollments (read-only). Use campaign_contact_id, not contact_id.",
    );
  listFlags(
    contacts
      .command("list <campaign_id>")
      .description("List campaign enrollments and stages"),
  )
    .option("--sort-order <order>", "asc or desc")
    .action(listEnrollments);
  contacts
    .command("get <campaign_id> <campaign_contact_id>")
    .description("Read one enrollment by enrollment ID, not contact_id")
    .option("--fields <fields>", "Comma-separated fields")
    .action((id, enrollment, options) =>
      getEnrollment(id, enrollment, options.fields),
    );
  contacts
    .command("status <campaign_id> <campaign_contact_id>")
    .description("Display enrollment ID and stage from the full record")
    .action((id, enrollment) =>
      getEnrollment(id, enrollment, "campaign_contact_id,stage"),
    );
}
