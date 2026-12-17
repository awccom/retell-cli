import { Command } from "commander";
import Retell from "retell-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { registerCampaignCommands } from "./inspect";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/output-formatter")>()),
  outputJson: vi.fn(),
  handleSdkError: vi.fn(),
}));
const request = vi.fn<typeof fetch>();
const campaign = { campaign_id: "camp_1", status: "running", name: "Fixture" };
const enrollment = {
  campaign_contact_id: "enrollment_2",
  contact_id: "person_3",
  stage: "enrolled",
};
const cursor = "abc+/=";
let program: Command;
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getRetellClient).mockReturnValue(
    new Retell({ apiKey: "fixture", fetch: request }),
  );
  program = new Command();
  registerCampaignCommands(program);
});
async function run(...args: string[]) {
  await program.parseAsync(args, { from: "user" });
}
function checkRequest(method: string, path: string, body?: unknown) {
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0]!;
  const target = new URL(String(url));
  expect(target.pathname + target.search).toBe(path);
  expect(init?.method).toBe(method);
  expect(init?.body ? JSON.parse(String(init.body)) : undefined).toEqual(body);
}

describe("read-only campaign commands", () => {
  it.each(["", " ", "stage,", ",,", "name, ,status"])(
    "rejects empty projection entries before requesting data: %j",
    async (fields) => {
      await run("campaigns", "list", "--fields", fields);
      expect(request).not.toHaveBeenCalled();
      expect(handleSdkError).toHaveBeenCalledWith(
        expect.objectContaining({ name: "ValidationError" }),
      );
    },
  );
  it("registers no lifecycle actions", () => {
    expect(program.commands.map((cmd) => cmd.name())).toEqual([
      "campaigns",
      "campaign-contacts",
    ]);
    for (const group of program.commands)
      expect(group.commands.map((c) => c.name()).sort()).toEqual([
        "get",
        "list",
        "status",
      ]);
  });
  it("lists filtered campaigns with full-length sort and an opaque cursor", async () => {
    const filter = {
      status: { type: "enum", op: "in", value: ["running", "scheduled"] },
      created_timestamp: { type: "range", op: "bt", value: [0, 42] },
    };
    const page = { items: [campaign], has_more: true, pagination_key: cursor };
    request.mockResolvedValueOnce(Response.json(page));
    await run(
      "campaigns",
      "list",
      "--filter",
      JSON.stringify(filter),
      "--search-query",
      "Fix",
      "--limit",
      "1",
      "--sort-order",
      "descending",
      "--pagination-key",
      cursor,
      "--fields",
      "status",
    );
    checkRequest("POST", "/list-campaign", {
      filter_criteria: filter,
      search_query: "Fix",
      limit: 1,
      sort_order: "descending",
      pagination_key: cursor,
    });
    expect(outputJson).toHaveBeenCalledWith({
      ...page,
      items: [{ status: "running" }],
    });
  });
  it("lists enrollments with abbreviated sort, false filters and total", async () => {
    const filter = {
      connected: { type: "boolean", op: "eq", value: false },
      stage: { type: "enum", op: "in", value: ["enrolled"] },
    };
    const page = {
      items: [enrollment],
      total: 5,
      has_more: true,
      pagination_key: cursor,
    };
    request.mockResolvedValueOnce(Response.json(page));
    await run(
      "campaign-contacts",
      "list",
      "camp_1",
      "--filter",
      JSON.stringify(filter),
      "--limit",
      "1",
      "--sort-order",
      "asc",
      "--pagination-key",
      cursor,
      "--fields",
      "campaign_contact_id,stage",
    );
    checkRequest("POST", "/list-campaign-contacts/camp_1", {
      filter_criteria: filter,
      limit: 1,
      sort_order: "asc",
      pagination_key: cursor,
    });
    expect(outputJson).toHaveBeenCalledWith({
      ...page,
      items: [{ campaign_contact_id: "enrollment_2", stage: "enrolled" }],
    });
  });
  it("preserves zero totals and terminal pages", async () => {
    const page = { items: [], total: 0, has_more: false };
    request.mockResolvedValueOnce(Response.json(page));
    await run("campaign-contacts", "list", "camp_1");
    checkRequest("POST", "/list-campaign-contacts/camp_1", {});
    expect(outputJson).toHaveBeenCalledWith(page);
  });
  it.each(["get", "status"])("reads campaign %s", async (action) => {
    request.mockResolvedValueOnce(Response.json(campaign));
    await run("campaigns", action, "camp_1");
    checkRequest("GET", "/get-campaign/camp_1");
    expect(outputJson).toHaveBeenCalledWith(
      action === "get"
        ? campaign
        : { campaign_id: "camp_1", status: "running" },
    );
  });
  it.each(["get", "status"])(
    "reads enrollment %s by campaign_contact_id",
    async (action) => {
      request.mockResolvedValueOnce(Response.json(enrollment));
      await run("campaign-contacts", action, "camp_1", "enrollment_2");
      checkRequest("GET", "/get-campaign-contact/camp_1/enrollment_2");
      expect(outputJson).toHaveBeenCalledWith(
        action === "get"
          ? enrollment
          : { campaign_contact_id: "enrollment_2", stage: "enrolled" },
      );
    },
  );
  it.each([
    ["campaigns", "list", "--sort-order", "asc"],
    ["campaign-contacts", "list", "camp_1", "--sort-order", "descending"],
    ["campaigns", "list", "--filter", '{"status":"draft"}'],
    ["campaigns", "list", "--filter", '{"schedule_type":"now"}'],
    [
      "campaign-contacts",
      "list",
      "camp_1",
      "--filter",
      '{"connected":{"op":"eq","type":"boolean","value":"false"}}',
    ],
    ["campaigns", "list", "--limit", "0"],
    ["campaigns", "list", "--pagination-key", ""],
    ["campaign-contacts", "get", "camp_1", "../bad"],
  ])("rejects invalid %s %s arguments", async (...args) => {
    await run(...args);
    expect(getRetellClient).not.toHaveBeenCalled();
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
  });
  it.each([
    ["campaigns", "list"],
    ["campaign-contacts", "get", "camp_1", "enrollment_2"],
  ])("reports %s %s errors, not empty results", async (...args) => {
    request.mockResolvedValueOnce(Response.json({}, { status: 404 }));
    await run(...args);
    expect(outputJson).not.toHaveBeenCalled();
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 404 }),
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
});
