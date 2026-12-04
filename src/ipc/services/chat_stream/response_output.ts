import { computeStreamingPatch } from "@/ipc/utils/stream_text_utils";

import { db } from "@/db";
import { messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import type { ChatStreamChunkPayload } from "@/chat_stream/protocol";

import { sendChatChunk } from "@/window_infrastructure/main/production_high_volume";

import { setPartialResponseForStream } from "./tracking";

import type { ChatStreamBindings } from "./bindings";

export function createStreamResponseUpdater(
  bindings: Pick<
    ChatStreamBindings,
    "abortController" | "placeholderAssistantMessage" | "event" | "req"
  >,
) {
  const { abortController, placeholderAssistantMessage, event, req } = bindings;
  let lastDbSaveAt = 0;
  // Tracks what was last sent to the renderer so we can emit only the
  // tail diff. `cleanFullResponse` may retroactively rewrite earlier
  // bytes inside an in-progress chareh-tag's attribute values, so we
  // compute the longest common prefix on each send rather than
  // assuming pure appends.
  let lastSentContent = "";

  const processResponseChunkUpdate = async ({
    fullResponse,
  }: {
    fullResponse: string;
  }) => {
    // Store the current partial response
    setPartialResponseForStream(abortController, fullResponse);
    // Save to DB (in case user is switching chats during the stream)
    const now = Date.now();
    if (now - lastDbSaveAt >= 150) {
      await db
        .update(messages)
        .set({ content: fullResponse })
        .where(eq(messages.id, placeholderAssistantMessage.id));

      lastDbSaveAt = now;
    }

    const patch = computeStreamingPatch(fullResponse, lastSentContent);
    lastSentContent = fullResponse;
    if (!patch) {
      return fullResponse;
    }
    sendChatChunk(event.sender, {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      streamingMessageId: placeholderAssistantMessage.id,
      streamingPatch: patch,
    } satisfies ChatStreamChunkPayload);
    return fullResponse;
  };

  return processResponseChunkUpdate;
}
