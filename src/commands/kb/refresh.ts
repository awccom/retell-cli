import { getRetellClient } from "../../services/retell-client";
import { handleSdkError, outputJson } from "../../services/output-formatter";

/** Submit once; a subsequent snapshot cannot identify this particular job. */
export async function refreshKnowledgeBaseCommand(
  knowledgeBaseId: string,
): Promise<void> {
  let client;
  try {
    if (!/^[a-zA-Z0-9_-]+$/.test(knowledgeBaseId)) {
      const error = new Error("Expected a valid knowledge_base_id");
      error.name = "ValidationError";
      throw error;
    }
    client = getRetellClient();
    await client.knowledgeBase.refresh(knowledgeBaseId, { maxRetries: 0 });
  } catch (error) {
    return handleSdkError(error);
  }

  const receipt = { knowledge_base_id: knowledgeBaseId, accepted: true };
  let current;
  try {
    current = await client.knowledgeBase.retrieve(knowledgeBaseId);
    if (current.knowledge_base_id !== knowledgeBaseId || !current.status) {
      throw new Error("Invalid knowledge base readback");
    }
  } catch {
    return outputJson({
      ...receipt,
      current_status: null,
      readback_error: `Could not read status. Check with retell kb get ${knowledgeBaseId} rather than resubmitting.`,
    });
  }
  outputJson({ ...receipt, current_status: current.status });
}
