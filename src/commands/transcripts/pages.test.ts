import { beforeEach, expect, it, vi } from "vitest";
import { listTranscriptsCommand } from "./list";
import { searchTranscriptsCommand } from "./search";
import { getRetellClient } from "../../services/retell-client";
import { outputJson, handleSdkError } from "../../services/output-formatter";
vi.mock("../../services/retell-client", () => ({
  getRetellClient: vi.fn(() => ({ call: { list } })),
}));
vi.mock("../../services/output-formatter", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/output-formatter")>()),
  outputJson: vi.fn(),
  handleSdkError: vi.fn(),
}));
const list = vi.fn();
beforeEach(() => vi.clearAllMocks());
it.each([
  "",
  "{}",
  '{"agent_id":"x"}',
  '{"agent":[]}',
  '{"agent":[{"agent_id":" "}]}',
  '{"agent":[{"agent_id":"x","version":"2"}]}',
  '{"agent":[{"agent_id":"x","versions":[2]}]}',
  '{"call_status":{"type":"enum","op":"in","value":["typo"]}}',
  '{"metadata":[{}]}',
  '{"start_timestamp":{"type":"range","op":"bt","value":[2,1]}}',
  '{"tool_calls":[{}]}',
  '{"duration_ms":null}',
])("rejects malformed criteria %s before dispatch", async (filter) => {
  await listTranscriptsCommand({ filter });
  expect(handleSdkError).toHaveBeenCalledWith(
    expect.objectContaining({ name: "ValidationError" }),
  );
  expect(getRetellClient).not.toHaveBeenCalled();
});
it("preserves multiple agent versions and keyed filters", async () => {
  const criteria = {
    agent: [{ agent_id: "a", version: [0, 2] }, { agent_id: "b" }],
    metadata: [{ key: "test", op: "eq", type: "boolean", value: false }],
  };
  list.mockResolvedValueOnce({ items: [], has_more: false, total: 0 });
  await listTranscriptsCommand({ filter: JSON.stringify(criteria) });
  expect(list).toHaveBeenCalledWith({ limit: 50, filter_criteria: criteria });
});
it.each([
  { agentId: " " },
  { status: "" },
  { paginationKey: "" },
  { since: "2025-02-30" },
])("rejects invalid search %j", async (options) => {
  await searchTranscriptsCommand(options);
  expect(getRetellClient).not.toHaveBeenCalled();
});
it("continues a projected agent/status/date search through a full final page", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const options = {
    agentId: "a",
    status: "ended",
    since: "2026-01-01",
    fields: "call_id",
    limit: 1,
    includeTotal: true,
  };
  const query = {
    limit: 1,
    include_total: true,
    sort_order: "descending",
    filter_criteria: {
      agent: [{ agent_id: "a" }],
      call_status: { type: "enum", op: "in", value: ["ended"] },
      start_timestamp: {
        type: "number",
        op: "ge",
        value: Date.parse(options.since),
      },
    },
  };
  list
    .mockResolvedValueOnce({
      items: [{ call_id: "first", agent_id: "a" }],
      total: 2,
      has_more: true,
      pagination_key: "opaque",
    })
    .mockResolvedValueOnce({
      items: [{ call_id: "last", agent_id: "a" }],
      total: 2,
      has_more: false,
    });
  await searchTranscriptsCommand(options);
  expect(list).toHaveBeenNthCalledWith(1, query);
  const first = vi.mocked(outputJson).mock.calls[0][0] as {
    pagination_key: string;
  };
  expect(first).toMatchObject({
    results: [{ call_id: "first" }],
    total_count: 1,
    total: 2,
    has_more: true,
    pagination_key: "opaque",
  });
  warn.mockClear();
  await searchTranscriptsCommand({
    ...options,
    paginationKey: first.pagination_key,
  });
  expect(list).toHaveBeenNthCalledWith(2, {
    ...query,
    pagination_key: "opaque",
  });
  expect(outputJson).toHaveBeenLastCalledWith(
    expect.objectContaining({
      results: [{ call_id: "last" }],
      total_count: 1,
      total: 2,
      has_more: false,
    }),
  );
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});
