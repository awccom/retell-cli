import Retell from "retell-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";
import { refreshKnowledgeBaseCommand } from "./refresh";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter");

describe("refreshKnowledgeBaseCommand", () => {
  const request = vi.fn<typeof fetch>();
  const id = "knowledge_base_123";

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getRetellClient).mockReturnValue(
      new Retell({ apiKey: "fixture", fetch: request, maxRetries: 2 }),
    );
  });

  it.each(["", "   ", "kb 1", "../kb_1", "kb_1?x"])(
    "rejects invalid ID %j before client setup",
    async (value) => {
      await refreshKnowledgeBaseCommand(value);
      expect(getRetellClient).not.toHaveBeenCalled();
      expect(handleSdkError).toHaveBeenCalledWith(
        expect.objectContaining({ name: "ValidationError" }),
      );
    },
  );

  it.each(["in_progress", "refreshing_in_progress", "complete", "error"])(
    "reports acceptance and the current %s snapshot, not the outcome of this job",
    async (status) => {
      request
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(
          Response.json({
            knowledge_base_id: id,
            status,
            knowledge_base_sources: [],
          }),
        );
      await refreshKnowledgeBaseCommand(id);
      expect(
        request.mock.calls.map(([url, init]) => [
          init?.method,
          new URL(String(url)).pathname,
        ]),
      ).toEqual([
        ["POST", `/refresh-knowledge-base/${id}`],
        ["GET", `/get-knowledge-base/${id}`],
      ]);
      expect(outputJson).toHaveBeenCalledWith({
        knowledge_base_id: id,
        accepted: true,
        current_status: status,
      });
    },
  );

  it("never retries a failed submission or reports acceptance", async () => {
    request.mockImplementation(async () => Response.json({}, { status: 500 }));
    await refreshKnowledgeBaseCommand("kb_1");
    expect(request).toHaveBeenCalledTimes(1);
    expect(handleSdkError).toHaveBeenCalled();
    expect(outputJson).not.toHaveBeenCalled();
  });

  it("keeps acceptance visible if the status read fails", async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    await refreshKnowledgeBaseCommand(id);
    expect(request).toHaveBeenCalledTimes(2);
    expect(outputJson).toHaveBeenCalledWith({
      knowledge_base_id: id,
      accepted: true,
      current_status: null,
      readback_error: expect.stringContaining("kb get"),
    });
    expect(handleSdkError).not.toHaveBeenCalled();
  });
});
