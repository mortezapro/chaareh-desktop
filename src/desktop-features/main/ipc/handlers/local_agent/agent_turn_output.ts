import { updateResponseInDb } from "./agent_turn_persistence";

import { type LocalAgentChat } from "./agent_turn_persistence";

import { sendResponseChunk } from "./agent_stream_output";

import { IpcMainInvokeEvent } from "electron";

import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import { sendChatChunk } from "@/ipc/utils/high_volume_delivery";
import { getAiMessagesJsonIfWithinLimit } from "@/ipc/utils/ai_messages_utils";

import type { ChatStreamParams } from "@/ipc/types";
import { escapeXmlContent } from "./tools/types";

import type { LocalAgentTurnState } from "./agent_turn_state";
const logger = log.scope("local_agent_handler");
/** Own the durable response, sidecar preview, and full/patch baseline for a turn. */
export function createAgentTurnOutput({
  event,
  req,
  placeholderMessageId,
  turn,
  getChat,
}: {
  event: IpcMainInvokeEvent;
  req: ChatStreamParams;
  placeholderMessageId: number;
  turn: LocalAgentTurnState;
  getChat: () => LocalAgentChat;
}) {
  // Tracks what was last sent to the renderer for the placeholder
  // assistant message so we can emit only the tail diff. Updated by both
  // streaming-patch sends and full-messages-replacement sends so that the
  // next tail patch is computed against the renderer's actual state.
  // Held in a ref object so sendResponseChunk can mutate it.
  const lastSentRef = { value: "" };
  turn.activeRetryReplayEvents = null;
  turn.postCompactionContentStart = null;
  turn.savedFinalAiMessages = false;
  turn.lastCompletedStepHistory = [];
  const persistCompactionFallback = async () => {
    if (turn.postCompactionContentStart === null || turn.savedFinalAiMessages)
      return;
    try {
      await db
        .update(messages)
        .set({
          aiMessagesJson: getAiMessagesJsonIfWithinLimit([
            {
              role: "assistant",
              content:
                turn.fullResponse.slice(turn.postCompactionContentStart) ||
                "Earlier output from this turn is represented by the preceding compaction summary.",
            },
          ]),
        })
        .where(eq(messages.id, placeholderMessageId));
    } catch (error) {
      logger.warn("Failed to persist compaction fallback history:", error);
    }
  };
  // Mid-turn compaction inserts a DB summary row for LLM history, but we render
  // the user-facing compaction indicator inline in the active assistant turn.
  const hiddenMessageIdsForStreaming = new Set<number>();
  // Convenience wrapper that binds the stream-invariant context args so call
  // sites only pass the two things that vary: the current response content and
  // whether to send the full messages array.
  const sendChunk = (
    response: string,
    { fullMessages = false }: { fullMessages?: boolean } = {},
  ) =>
    sendResponseChunk(
      event,
      req.chatId,
      req.invocationRef,
      req.streamId,
      getChat(),
      response,
      placeholderMessageId,
      hiddenMessageIdsForStreaming,
      fullMessages,
      lastSentRef,
    );
  // Sidecar preview send — independent of the patch protocol. The renderer
  // overlays this string after the message's parsed blocks and clears the
  // overlay when content is empty. Used for tool-input XML preview.
  const sendPreview = (content: string) => {
    sendChatChunk(event.sender, {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      streamingPreview: { content },
    });
  };
  const commitToolXml = (finalXml: string, toolCallId?: string) => {
    const xmlChunk = `${finalXml}\n`;
    turn.fullResponse += xmlChunk;
    const shouldClearPreview =
      toolCallId === undefined ||
      turn.streamingPreviewToolCallId === toolCallId;
    if (shouldClearPreview) {
      turn.streamingPreview = "";
      turn.streamingPreviewToolCallId = null;
    }
    updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
    if (shouldClearPreview) {
      sendPreview("");
    }
  };
  turn.postMidTurnCompactionStartStep = null;

  const appendInlineCompactionToTurn = async (
    summary?: string,
    backupPath?: string,
  ) => {
    const summaryText =
      summary && summary.trim().length > 0 ? summary : "گفت‌وگو فشرده شد.";
    const inlineCompaction = `<chareh-compaction title="گفت‌وگو فشرده شد" state="finished">\n${escapeXmlContent(summaryText)}\n</chareh-compaction>`;
    const backupPathNote = backupPath
      ? `\nIf you need to retrieve earlier parts of the conversation history, you can read the backup file at: ${backupPath}\nNote: This file may be large. Read only the sections you need or use grep to search for specific content rather than reading the entire file.`
      : "";
    const separator =
      turn.fullResponse.length > 0 && !turn.fullResponse.endsWith("\n")
        ? "\n"
        : "";
    turn.fullResponse = `${turn.fullResponse}${separator}${inlineCompaction}${backupPathNote}\n`;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
  };

  return {
    hiddenMessageIdsForStreaming,
    persistCompactionFallback,
    sendChunk,
    sendPreview,
    commitToolXml,
    appendInlineCompactionToTurn,
  };
}
