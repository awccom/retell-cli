import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { writeFileSync, unlinkSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { updateLlmCommand } from "./update";
import * as retellClient from "../../services/retell-client";
import * as outputFormatter from "../../services/output-formatter";

vi.mock("../../services/retell-client");
vi.mock("../../services/output-formatter", async () => {
  const actual = await vi.importActual("../../services/output-formatter");
  return {
    ...actual,
    outputJson: vi.fn(),
    handleSdkError: vi.fn(),
    filterFields: vi.fn((data, _fields) => data),
  };
});

describe("updateLlmCommand", () => {
  let mockClient: any;
  const tmpFile = join(tmpdir(), `retell-cli-llm-update-${process.pid}.json`);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-31T23:59:59Z"));
    mockClient = {
      llm: {
        retrieve: vi.fn().mockResolvedValue({ states: null }),
        update: vi.fn().mockResolvedValue({ llm_id: "llm_1" }),
      },
    };
    vi.mocked(retellClient.getRetellClient).mockReturnValue(mockClient);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (existsSync(tmpFile)) unlinkSync(tmpFile);
  });

  it.each([{ states: [{ name: "hello" }] }, { starting_state: "hello" }])(
    "refuses to turn a single prompt into a multi-prompt LLM with %j",
    async (body) => {
      writeFileSync(tmpFile, JSON.stringify(body));
      await updateLlmCommand("llm_1", { file: tmpFile, version: "3" });
      expect(mockClient.llm.update).not.toHaveBeenCalled();
      expect(mockClient.llm.retrieve).toHaveBeenCalledWith("llm_1", {
        version: 3,
      });
      expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "ValidationError",
          message: expect.stringMatching(/conversation flow/i),
        }),
      );
    },
  );

  it("passes through supported edits on the selected multi-prompt version", async () => {
    mockClient.llm.retrieve.mockResolvedValue({ states: [{ name: "hello" }] });
    const body = {
      starting_state: "hello",
      states: [{ name: "hello", state_prompt: "Hi", tools: [], edges: [] }],
      version: 2,
    };
    writeFileSync(tmpFile, JSON.stringify(body));
    await updateLlmCommand("llm_1", { file: tmpFile });
    expect(mockClient.llm.retrieve).toHaveBeenCalledWith("llm_1", {
      version: 2,
    });
    expect(mockClient.llm.update).toHaveBeenCalledWith("llm_1", body);
  });

  it("after retirement, refuses even general edits to a multi-prompt LLM but allows single prompts", async () => {
    vi.setSystemTime(new Date("2027-02-01T00:00:00Z"));
    mockClient.llm.retrieve.mockResolvedValueOnce({
      states: [{ name: "hello" }],
    });
    const body = { general_prompt: "Hi" };
    writeFileSync(tmpFile, JSON.stringify(body));
    await updateLlmCommand("llm_1", { file: tmpFile });
    expect(mockClient.llm.update).not.toHaveBeenCalled();
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/2027-02-01.*conversation flow/i),
      }),
    );
    await updateLlmCommand("llm_2", { file: tmpFile });
    expect(mockClient.llm.update).toHaveBeenCalledWith("llm_2", body);
  });

  it("sends body from --file", async () => {
    writeFileSync(tmpFile, JSON.stringify({ general_prompt: "new prompt" }));
    await updateLlmCommand("llm_1", { file: tmpFile });
    expect(mockClient.llm.update).toHaveBeenCalledWith("llm_1", {
      general_prompt: "new prompt",
    });
  });

  it("rejects non-numeric --version", async () => {
    writeFileSync(tmpFile, JSON.stringify({ general_prompt: "p" }));
    await updateLlmCommand("llm_1", { file: tmpFile, version: "latest" });
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
  });

  it("rejects empty body file even when --version is provided", async () => {
    writeFileSync(tmpFile, JSON.stringify({}));
    await updateLlmCommand("llm_1", { file: tmpFile, version: "1" });
    expect(outputFormatter.handleSdkError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ValidationError" }),
    );
    expect(mockClient.llm.update).not.toHaveBeenCalled();
  });

  it("passes --version as version in the SDK params object", async () => {
    writeFileSync(tmpFile, JSON.stringify({ general_prompt: "p" }));
    await updateLlmCommand("llm_1", { file: tmpFile, version: "3" });
    expect(mockClient.llm.update).toHaveBeenCalledWith("llm_1", {
      general_prompt: "p",
      version: 3,
    });
  });
});
