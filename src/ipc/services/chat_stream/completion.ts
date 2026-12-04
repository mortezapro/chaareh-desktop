import { db } from "@/db";
import { chats, messages } from "@/db/schema";
import { scheduleChatSearchIndexing } from "@/desktop-features/main/ipc/handlers/local_agent/chat_search_indexer";
import { and, eq, isNull } from "drizzle-orm";

import type {
  ChatStreamChunkPayload,
  ChatStreamEndPayload,
  ChatStreamErrorPayload,
} from "@/chat_stream/protocol";

import { processFullResponseActions } from "@/ipc/processors/response_processor";
import { getcharehExecuteSqlTags } from "@/ipc/utils/chareh_tag_parser";
import { doesSqlDeleteData } from "@/lib/sqlSchemaMutation";

import log from "electron-log";

import { safeSend } from "@/ipc/utils/safe_sender";
import { sendChatChunk } from "@/window_infrastructure/main/production_high_volume";

import { appendCancelledResponseNotice } from "@/shared/chatCancellation";

import { readSettings } from "@/main/settings";

import { recordCharehTrainingInteraction } from "@/main/chareh_training_data";

import { toRendererMessage } from "@/ipc/utils/renderer_chat_message";

import { takePartialResponseForStream } from "./tracking";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function completeStreamResponse(
  bindings: Pick<
    ChatStreamBindings,
    | "abortController"
    | "placeholderAssistantMessage"
    | "req"
    | "state"
    | "mode"
    | "userPrompt"
    | "event"
  >,
) {
  const {
    abortController,
    placeholderAssistantMessage,
    req,
    state,
    mode,
    userPrompt,
    event,
  } = bindings;
  // If the stream was aborted but didn't throw (e.g. stream ended gracefully),
  // save the cancellation notice to the placeholder message.
  if (abortController.signal.aborted) {
    const partialResponse = takePartialResponseForStream(abortController);
    try {
      await db
        .update(messages)
        .set({
          content: appendCancelledResponseNotice(partialResponse),
        })
        .where(eq(messages.id, placeholderAssistantMessage.id));
      // Settled (cancelled): index this turn's messages for chat search
      scheduleChatSearchIndexing();
    } catch (error) {
      logger.error(
        `Error saving cancelled response for chat ${req.chatId}:`,
        error,
      );
    }
  }

  // PROTOCOL-GROUNDED REGION: handler terminal emission, outer catch,
  // guarded transport end, and completion resolution. Keep in sync with
  // src/chat_stream/host_transition.ts.
  // Only save the response and process it if we weren't aborted
  if (!abortController.signal.aborted && state.fullResponse) {
    // Scrape from: <chareh-chat-summary>Renaming profile file</chareh-chat-title>
    const chatTitle = state.fullResponse.match(
      /<chareh-chat-summary>(.*?)<\/chareh-chat-summary>/,
    );
    if (chatTitle) {
      await db
        .update(chats)
        .set({ title: chatTitle[1] })
        .where(and(eq(chats.id, req.chatId), isNull(chats.title)));
    }
    const chatSummary = chatTitle?.[1];

    // Update the placeholder assistant message with the full response
    await db
      .update(messages)
      .set({ content: state.fullResponse })
      .where(eq(messages.id, placeholderAssistantMessage.id));
    // Settled: index this turn's messages for chat search
    scheduleChatSearchIndexing();
    const latestSettings = readSettings();
    const shouldAutoApply =
      latestSettings.autoApproveChanges && mode.mode !== "ask";
    const hasDestructiveSql =
      shouldAutoApply &&
      getcharehExecuteSqlTags(state.fullResponse).some((query) =>
        doesSqlDeleteData(query.content),
      );
    // This is intentionally after completion and is a no-op unless the user
    // explicitly opted in to the separately versioned training-data consent.
    // Only the two public, documented interaction modes enter this corpus.
    if (mode.mode === "build" || mode.mode === "ask") {
      recordCharehTrainingInteraction({
        settings: latestSettings,
        prompt: userPrompt,
        response: state.fullResponse,
        model: latestSettings.selectedModel.name,
        chatMode: mode.mode,
        outcome: "completed",
      });
    }
    if (shouldAutoApply && !hasDestructiveSql) {
      const status = await processFullResponseActions(
        state.fullResponse,
        req.chatId,
        {
          chatSummary,
          messageId: placeholderAssistantMessage.id,
        }, // Use placeholder ID
      );

      const chat = await db.query.chats.findFirst({
        where: eq(chats.id, req.chatId),
        with: {
          messages: {
            orderBy: (messages, { asc }) => [
              asc(messages.createdAt),
              asc(messages.id),
            ],
          },
        },
      });

      sendChatChunk(event.sender, {
        chatId: req.chatId,
        invocationRef: req.invocationRef,
        streamId: req.streamId,
        messages: chat!.messages.map(toRendererMessage),
      } satisfies ChatStreamChunkPayload);

      if (status.error) {
        safeSend(event.sender, "chat:response:error", {
          chatId: req.chatId,
          invocationRef: req.invocationRef,
          streamId: req.streamId,
          error: `Sorry, there was an error applying the AI's changes: ${status.error}`,
          warningMessages: status.warningMessages,
        } satisfies ChatStreamErrorPayload);
      }

      // Signal that the stream has completed
      const terminalResponse = {
        chatId: req.chatId,
        invocationRef: req.invocationRef,
        streamId: req.streamId,
        updatedFiles: status.updatedFiles ?? false,
        extraFiles: status.extraFiles,
        extraFilesError: status.extraFilesError,
        warningMessages: status.warningMessages,
        chatSummary,
      } satisfies ChatStreamEndPayload;
      safeSend(event.sender, "chat:response:end", terminalResponse);
    } else {
      const terminalResponse = {
        chatId: req.chatId,
        invocationRef: req.invocationRef,
        streamId: req.streamId,
        updatedFiles: false,
        chatSummary,
      } satisfies ChatStreamEndPayload;
      safeSend(event.sender, "chat:response:end", terminalResponse);
    }
  }
}
