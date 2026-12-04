import {
  loadLocalAgentChat,
  type LocalAgentChat,
} from "./agent_turn_persistence";

import { IpcMainInvokeEvent } from "electron";

import log from "electron-log";

import { type UserSettings } from "@/lib/schemas";

import type { ChatStreamParams } from "@/ipc/types";
import { escapeXmlContent } from "./tools/types";

import {
  isChatPendingCompaction,
  performCompaction,
} from "@/ipc/handlers/compaction/compaction_handler";

import type { createAgentTurnOutput } from "./agent_turn_output";
import type { LocalAgentTurnState } from "./agent_turn_state";
const logger = log.scope("local_agent_handler");
export type PendingAgentCompactionOptions = {
  showOnTopOfCurrentResponse?: boolean;
  force?: boolean;
};
type Output = ReturnType<typeof createAgentTurnOutput>;
/** Refresh the live chat only after successful compaction; preserve visible output. */
export async function performPendingAgentCompaction(
  options: PendingAgentCompactionOptions | undefined,
  bindings: {
    settings: UserSettings;
    event: IpcMainInvokeEvent;
    req: ChatStreamParams;
    appPath: string;
    charehRequestId: string;
    abortController: AbortController;
    chat: LocalAgentChat;
    loadChat: () => ReturnType<typeof loadLocalAgentChat>;
    hiddenMessageIdsForStreaming: Set<number>;
    turn: LocalAgentTurnState;
    sendChunk: Output["sendChunk"];
    appendInlineCompactionToTurn: Output["appendInlineCompactionToTurn"];
  },
) {
  const {
    settings,
    event,
    req,
    appPath,
    charehRequestId,
    abortController,
    loadChat,
    hiddenMessageIdsForStreaming,
    turn,
    sendChunk,
    appendInlineCompactionToTurn,
  } = bindings;

  if (
    settings.enableContextCompaction === false ||
    (!options?.force && !(await isChatPendingCompaction(req.chatId)))
  ) {
    return false;
  }

  logger.info(`Performing pending compaction for chat ${req.chatId}`);
  const existingCompactionSummaryIds = new Set(
    bindings.chat.messages
      .filter((message) => message.isCompactionSummary)
      .map((message) => message.id),
  );
  const compactionResult = await performCompaction(
    event,
    req.chatId,
    appPath,
    charehRequestId,
    (accumulatedSummary: string) => {
      // Stream compaction summary to the frontend in real-time.
      // During mid-turn compaction, keep already streamed content visible.
      // streamingPreview rides a separate overlay channel — do NOT mix it
      // into message.content here; the renderer continues to show its
      // preview overlay alongside this compaction-progress block.
      const compactionPreview = `<chareh-compaction title="در حال فشرده‌سازی گفت‌وگو">\n${escapeXmlContent(accumulatedSummary)}\n</chareh-compaction>`;
      const previewContent = options?.showOnTopOfCurrentResponse
        ? `${turn.fullResponse}\n${compactionPreview}`
        : compactionPreview;
      sendChunk(previewContent, { fullMessages: true });
    },
    {
      // Mid-turn compaction should not render as a separate message above the
      // current turn on subsequent streams, so keep its DB timestamp in turn order.
      createdAtStrategy: options?.showOnTopOfCurrentResponse
        ? "now"
        : "before-latest-user",
      abortSignal: abortController.signal,
    },
  );
  if (compactionResult.skipped) {
    return false;
  }
  if (compactionResult.aborted) {
    return false;
  }
  if (!compactionResult.success) {
    logger.warn(
      `Compaction failed for chat ${req.chatId}: ${compactionResult.error}`,
    );
    // Continue anyway - compaction failure shouldn't block the conversation
  }

  // Re-query to pick up the newly inserted compaction summary message.
  // Only update if compaction succeeded — a failed compaction may have left
  // partial state that would corrupt subsequent message history.
  if (compactionResult.success) {
    const refreshedChat = await loadChat();
    if (refreshedChat?.app) {
      bindings.chat = refreshedChat as LocalAgentChat;
    }

    if (options?.showOnTopOfCurrentResponse) {
      for (const message of bindings.chat.messages) {
        if (
          message.isCompactionSummary &&
          !existingCompactionSummaryIds.has(message.id)
        ) {
          hiddenMessageIdsForStreaming.add(message.id);
        }
      }
      await appendInlineCompactionToTurn(
        compactionResult.summary,
        compactionResult.backupPath,
      );
    }
  }

  if (options?.showOnTopOfCurrentResponse) {
    // streamingPreview rides the overlay channel; don't double-render it
    // by mixing into message.content here.
    sendChunk(turn.fullResponse, { fullMessages: true });
  }

  return compactionResult.success;
}
