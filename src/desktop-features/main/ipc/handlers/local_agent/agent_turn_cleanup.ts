import { clearTodosOnCancel } from "./agent_turn_persistence";
import { clearPendingLocalAgentInputsForChat } from "./agent_turn_inputs";

import { getErrorMessageWithDetails } from "./agent_stream_errors";

import { observeTask } from "@/ipc/services/task_observations";

import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import { safeSend } from "@/ipc/utils/safe_sender";
import { getAiMessagesJsonIfWithinLimit } from "@/ipc/utils/ai_messages_utils";
import { deleteAppBlueprintForChat } from "@/ipc/handlers/app_blueprint_handlers";

import { cancelSubagent } from "./subagents/subagent_manager";
import {
  closeMutationActor,
  endTurnFinalization,
} from "./subagents/mutation_activity_tracker";

import { appendCancelledResponseNotice } from "@/shared/chatCancellation";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
/** Quiesce children before reporting cancellation or failure to the renderer. */
export async function failAgentTurn(
  error: unknown,
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "managedKey"
    | "turn"
    | "req"
    | "abortController"
    | "spawnedSubagentThreadIds"
    | "placeholderMessageId"
    | "event"
    | "appPath"
    | "chat"
    | "warningMessages"
  >,
) {
  const {
    managedKey,
    turn,
    req,
    abortController,
    spawnedSubagentThreadIds,
    placeholderMessageId,
    event,
    appPath,
    warningMessages,
  } = bindings;

  if (managedKey)
    observeTask(managedKey, "interrupted", {
      error: error instanceof Error ? error.message : String(error),
    });
  if (turn.rootMutationOwner)
    closeMutationActor(turn.rootMutationOwner.actorRunId);
  // Clean up any pending consent/questionnaire/integration requests for this chat to prevent
  // stale UI banners and orphaned promises
  clearPendingLocalAgentInputsForChat(req.chatId);
  // Only drop the app blueprint itself on explicit cancellation — a transient
  // stream error should leave the plan around so the user can retry from
  // the same approval state instead of losing their edits.
  if (abortController.signal.aborted) {
    deleteAppBlueprintForChat(req.chatId);
  }

  // A terminal root failure must not leave child work running after the UI
  // reports that the owning turn has ended. This is especially important for
  // Implementers, which may still have tracked mutation activity and edit files.
  await Promise.allSettled(
    spawnedSubagentThreadIds.map((threadId) =>
      cancelSubagent(req.chatId, threadId),
    ),
  );

  if (abortController.signal.aborted) {
    // Handle cancellation
    await db
      .update(messages)
      .set({
        content: appendCancelledResponseNotice(turn.fullResponse ?? ""),
      })
      .where(eq(messages.id, placeholderMessageId));
    await clearTodosOnCancel(
      event,
      appPath,
      bindings.chat.id,
      turn.persistedTodos,
    );
    return false; // Cancelled - don't consume quota
  }

  logger.error("Local agent error:", error);
  safeSend(event.sender, "chat:response:error", {
    chatId: req.chatId,
    invocationRef: req.invocationRef,
    streamId: req.streamId,
    error: `Error: ${getErrorMessageWithDetails(error)}`,
    warningMessages:
      warningMessages.length > 0 ? [...new Set(warningMessages)] : undefined,
  });
  return false; // Error - don't consume quota
}
/** Preserve completed tool history before releasing finalization and previews. */
export async function settleAgentTurn(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "turn"
    | "placeholderMessageId"
    | "mutationTurnId"
    | "persistCompactionFallback"
    | "sendPreview"
  > & { finishTask: (() => void) | undefined },
) {
  const {
    turn,
    placeholderMessageId,
    mutationTurnId,
    persistCompactionFallback,
    sendPreview,
    finishTask,
  } = bindings;

  if (!turn.savedFinalAiMessages && turn.lastCompletedStepHistory.length > 0) {
    try {
      const checkpoint = getAiMessagesJsonIfWithinLimit(
        turn.lastCompletedStepHistory,
      );
      if (checkpoint) {
        await db
          .update(messages)
          .set({ aiMessagesJson: checkpoint })
          .where(eq(messages.id, placeholderMessageId));
        turn.savedFinalAiMessages = true;
      }
    } catch (error) {
      logger.warn("Failed to checkpoint completed tool history", error);
    }
  }
  finishTask?.();
  await persistCompactionFallback();
  endTurnFinalization(mutationTurnId);
  // If an in-progress tool's XML preview was overlaid in the renderer
  // and the stream tore down before onXmlComplete could commit and
  // clear it (cancel, error, abort), explicitly clear the overlay so
  // a stale XML preview doesn't persist past stream end. Idempotent
  // when the overlay is already empty.
  if (turn.streamingPreview.length > 0) {
    sendPreview("");
    turn.streamingPreview = "";
    turn.streamingPreviewToolCallId = null;
  }
}
