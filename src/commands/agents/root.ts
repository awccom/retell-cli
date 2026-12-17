import Retell from "retell-sdk";
import { z } from "zod";
import { getRetellClient } from "../../services/retell-client";
import { loadJsonArg } from "../../services/json-arg";
import { handleSdkError, outputJson } from "../../services/output-formatter";

const tagName = z
  .string()
  .regex(/^(?!latest$|latest_published$|v\d+$)[a-z][a-z0-9_-]{0,19}$/);
const tagChange = z
  .strictObject({
    version: z.int().nonnegative().nullable().optional(),
    dynamic_variables: z.record(z.string(), z.string()).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
const tagPatch = z
  .record(tagName, tagChange.nullable())
  .refine(
    (tags) =>
      Object.keys(tags).length > 0 &&
      tags.prod !== null &&
      tags.staging !== null,
  );

function invalid(message: string): never {
  throw Object.assign(new Error(message), { name: "ValidationError" });
}

function checkId(id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) invalid("Expected a valid agent_id");
}

/** The revision is an HTTP header, not a version in the agent body. */
export async function getAgentRootCommand(id: string): Promise<void> {
  try {
    checkId(id);
    const { data, response } = await getRetellClient()
      .agent.getRoot(id)
      .withResponse();
    outputJson({ ...data, etag: response.headers.get("etag") });
  } catch (error) {
    handleSdkError(error);
  }
}

/** Never replace a stale precondition with a fresh one on the caller's behalf. */
export async function updateAgentRootCommand(
  id: string,
  options: { ifMatch?: string; tags?: string },
): Promise<void> {
  try {
    checkId(id);
    const { ifMatch } = options;
    if (!ifMatch || ifMatch === '"*"' || !/^"[!#-~]+"$/.test(ifMatch)) {
      invalid(
        "--if-match requires one quoted, strong ETag from agents get-root (not a wildcard)",
      );
    }
    const tags = tagPatch.safeParse(loadJsonArg(options.tags, "--tags"));
    if (!tags.success)
      invalid(
        "--tags requires named changes to version or dynamic_variables, or null to delete a custom tag. prod and staging cannot be deleted.",
      );
    const { data, response } = await getRetellClient()
      .agent.updateRoot(
        id,
        { "If-Match": ifMatch, tags: tags.data },
        { maxRetries: 0 },
      )
      .withResponse();
    outputJson({ ...data, etag: response.headers.get("etag") });
  } catch (error) {
    if (error instanceof Retell.APIError && error.status === 412) {
      return handleSdkError(error, {
        hint: "Root changed. Run agents get-root again and review the changes before resubmitting.",
      });
    }
    handleSdkError(error);
  }
}
