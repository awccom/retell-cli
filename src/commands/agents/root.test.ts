import Retell from "retell-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { getAgentRootCommand, updateAgentRootCommand } from "./root";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter");

const request = vi.fn<typeof fetch>();
const id = "agent_fixture";
const root = {
  agent_id: id,
  tags: { prod: { version: 5 }, staging: {} },
  is_suspended: false,
  user_modified_timestamp: 3,
};
const ifMatch = '"old,opaque"';
const patch = {
  staging: { version: 0 },
  qa: { dynamic_variables: { mode: "test" } },
  obsolete: null,
  candidate: { version: null, dynamic_variables: null },
};
const tags = JSON.stringify(patch);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getRetellClient).mockReturnValue(
    new Retell({ apiKey: "fixture", fetch: request, maxRetries: 2 }),
  );
});

describe("agent root", () => {
  it("reads the unversioned root and preserves header quotes", async () => {
    request.mockResolvedValueOnce(
      Response.json(root, { headers: { ETag: ifMatch } }),
    );
    await getAgentRootCommand(id);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/get-agent-root\/agent_fixture$/),
      expect.objectContaining({ method: "GET" }),
    );
    expect(outputJson).toHaveBeenCalledWith({ ...root, etag: ifMatch });
  });
  it("does not invent an ETag when the header is missing", async () => {
    request.mockResolvedValueOnce(Response.json(root));
    await getAgentRootCommand(id);
    expect(outputJson).toHaveBeenCalledWith({ ...root, etag: null });
  });
  it("sends just the requested tag changes once and reports the replacement ETag", async () => {
    request.mockResolvedValueOnce(
      Response.json(root, { headers: { etag: '"new"' } }),
    );
    await updateAgentRootCommand(id, { ifMatch, tags });
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0]!;
    expect(String(url)).toMatch(/\/update-agent-root\/agent_fixture$/);
    expect(init?.method).toBe("PATCH");
    expect(new Headers(init?.headers).get("if-match")).toBe(ifMatch);
    expect(JSON.parse(String(init?.body))).toEqual({ tags: patch });
    expect(outputJson).toHaveBeenCalledWith({ ...root, etag: '"new"' });
  });
  it.each([
    undefined,
    "",
    "*",
    '"*"',
    '""',
    'W/"weak"',
    '"a", "b"',
    "bad",
    '"bad\nvalue"',
  ])("rejects precondition %j", async (value) => {
    await updateAgentRootCommand(id, { tags, ifMatch: value });
    expect(getRetellClient).not.toHaveBeenCalled();
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
  });
  it.each([
    {},
    [],
    { prod: null },
    { staging: null },
    { latest: null },
    { v2: null },
    { qa: {} },
    { qa: { version: -1 } },
    { qa: { version: 1, extra: true } },
    { qa: { dynamic_variables: { x: false } } },
    { is_suspended: false },
  ])("refuses unintended changes %j", async (value) => {
    await updateAgentRootCommand(id, { tags: JSON.stringify(value), ifMatch });
    expect(getRetellClient).not.toHaveBeenCalled();
    expect(handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
  });
  it.each([412, 500])("does not retry or fall back on %i", async (status) => {
    request.mockImplementation(async () => Response.json({}, { status }));
    await updateAgentRootCommand(id, { tags, ifMatch });
    expect(request).toHaveBeenCalledTimes(1);
    expect(outputJson).not.toHaveBeenCalled();
    if (status === 412)
      expect(vi.mocked(handleSdkError).mock.calls[0]?.[1]).toMatchObject({
        hint: expect.stringContaining("get-root"),
      });
    expect(vi.mocked(handleSdkError).mock.calls[0]?.[0]).toMatchObject({
      status,
    });
  });
});
