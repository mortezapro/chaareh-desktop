import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import type { StreamTextOnFinishCallback } from "ai";
import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function finishAgentUsage(
  response: Parameters<StreamTextOnFinishCallback>[0],
  bindings: Pick<LocalAgentPhaseBindings, "placeholderMessageId">,
) {
  const { placeholderMessageId } = bindings;

  const totalTokens = response.usage?.totalTokens;
  const inputTokens = response.usage?.inputTokens;
  const cachedInputTokens = response.usage?.cachedInputTokens;
  logger.log(
    "Total tokens used:",
    totalTokens,
    "Input tokens:",
    inputTokens,
    "Cached input tokens:",
    cachedInputTokens,
    "Cache hit ratio:",
    cachedInputTokens ? (cachedInputTokens ?? 0) / (inputTokens ?? 0) : 0,
  );
  if (typeof totalTokens === "number") {
    await db
      .update(messages)
      .set({ maxTokensUsed: totalTokens })
      .where(eq(messages.id, placeholderMessageId))
      .catch((err) => logger.error("Failed to save token count", err));
  }
}
