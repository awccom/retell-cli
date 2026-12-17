import Retell from "retell-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { searchPhoneNumbersCommand } from "./search";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/output-formatter")>()),
  handleSdkError: vi.fn(),
  outputJson: vi.fn(),
}));

describe("searchPhoneNumbersCommand", () => {
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getRetellClient).mockReturnValue(
      new Retell({ apiKey: "fixture", fetch: request }),
    );
  });

  it("posts typed criteria, keeping sort and pagination in the query across pages", async () => {
    const enabled = { type: "boolean", op: "eq", value: true };
    const tags = { type: "enum", op: "in", value: ["production"] };
    const criteria = {
      inbound_agents: [{ agent_id: "agent_in", version: [0, 2] }],
      outbound_agents: [{ agent_id: "agent_out" }],
      inbound_agent_tags: tags,
      outbound_agent_tags: tags,
      branded_call: enabled,
      verified_number: enabled,
      sms: enabled,
      phone_number_type: {
        type: "enum",
        op: "in",
        value: ["custom", "retell-bandwidth"],
      },
      spam_status: { type: "enum", op: "in", value: ["not_enrolled"] },
    };
    const options = {
      query: "Support",
      filter: JSON.stringify(criteria),
      limit: "1",
      sortOrder: "ascending",
      fields: "nickname",
    };
    const cursor = "next+/=";
    request
      .mockResolvedValueOnce(
        Response.json({
          items: [{ nickname: "Support A", phone_number_type: "custom" }],
          has_more: true,
          pagination_key: cursor,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ items: [{ nickname: "Support B" }], has_more: false }),
      );
    await searchPhoneNumbersCommand(options);
    expect(request).toHaveBeenCalledTimes(1);
    expect(outputJson).toHaveBeenCalledWith({
      items: [{ nickname: "Support A" }],
      has_more: true,
      pagination_key: cursor,
    });
    await searchPhoneNumbersCommand({ ...options, paginationKey: cursor });
    expect(outputJson).toHaveBeenLastCalledWith({
      items: [{ nickname: "Support B" }],
      has_more: false,
    });
    expect(request).toHaveBeenCalledTimes(2);
    for (const [index, [url, init]] of request.mock.calls.entries()) {
      const target = new URL(String(url));
      expect(init?.method).toBe("POST");
      expect(target.pathname).toBe("/v2/list-phone-numbers");
      expect(Object.fromEntries(target.searchParams)).toEqual({
        limit: "1",
        sort_order: "ascending",
        ...(index === 1 ? { pagination_key: cursor } : {}),
      });
      expect(JSON.parse(String(init?.body))).toEqual({
        filter_criteria: { ...criteria, query: "Support" },
      });
    }
  });

  it("preserves an empty page", async () => {
    request.mockResolvedValueOnce(
      Response.json({ items: [], has_more: false }),
    );
    await searchPhoneNumbersCommand({
      filter: '{"query":"absent"}',
      limit: "1000",
    });
    expect(outputJson).toHaveBeenCalledWith({ items: [], has_more: false });
  });

  it.each([
    {},
    { query: " " },
    { filter: "" },
    { filter: "{}" },
    { filter: "[" },
    { filter: '{"query":"x"}', query: "y" },
    { filter: "{}", filterFile: "missing" },
    { filter: '{"area_code":415}' },
    { filter: '{"query":"ok","extra":1}' },
    { filter: '{"inbound_agents":[{"agent_id":"a","version":[-1]}]}' },
    { filter: '{"outbound_agents":[{"agent_id":"a","weight":1}]}' },
    { filter: '{"sms":{"type":"boolean","op":"eq","value":false}}' },
    {
      filter: '{"phone_number_type":{"type":"enum","op":"in","value":["bad"]}}',
    },
    { query: "a", limit: "0" },
    { query: "a", limit: "1001" },
    { query: "a", limit: "1.5" },
    { query: "a", sortOrder: "asc" },
    { query: "a", paginationKey: " " },
  ])("rejects %j before client setup", async (options) => {
    await searchPhoneNumbersCommand(options);
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
    expect(getRetellClient).not.toHaveBeenCalled();
  });
});
