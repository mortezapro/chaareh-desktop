import {
  clearTodosOnCancel,
  updateResponseInDb,
} from "./agent_turn_persistence";

import {
  shouldStopAfterAppBlueprintWrite,
  buildImplementerOutcomeNotices,
} from "./agent_stream_policy";

import {
  updateManagedBinding,
  getManagedBinding,
} from "@/ipc/services/managed_task_store";
import { observeTask } from "@/ipc/services/task_observations";
import { MANAGED_PROVIDER, managedJSON } from "@/ipc/utils/managed_ai";

import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";
import { scheduleChatSearchIndexing } from "./chat_search_indexer";
import { ischarehProEnabled } from "@/lib/schemas";

import { safeSend } from "@/ipc/utils/safe_sender";

import { publishQueryInvalidations } from "@/ipc/utils/query_invalidation_delivery";

import { commitAllChanges } from "./processors/file_operations";
import { getAiMessagesJsonIfWithinLimit } from "@/ipc/utils/ai_messages_utils";

import {
  cancelSubagent,
  isAcceptableImplementerJoinStatus,
  waitForOwnedSubagentsAndSealTurn,
} from "./subagents/subagent_manager";
import { closeMutationActor } from "./subagents/mutation_activity_tracker";
import { buildImplementerFailureReport } from "./subagents/subagent_failure_reporting";

import type { ChatResponseEnd } from "@/ipc/types";
import { escapeXmlAttr, escapeXmlContent } from "./tools/types";
import { sendTelemetryEvent } from "@/ipc/utils/telemetry";
import { hasIncompleteTodos } from "./prepare_step_utils";

import { appendCancelledResponseNotice } from "@/shared/chatCancellation";
import { MODEL_REFUSAL_WARNING } from "@/ipc/utils/model_refusal";

import { charehError, charehErrorKind } from "@/errors/chareh_error";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function completeAgentTurn(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "ctx"
    | "abortController"
    | "spawnedSubagentThreadIds"
    | "readOnly"
    | "planModeOnly"
    | "mutationTurnId"
    | "turn"
    | "placeholderMessageId"
    | "event"
    | "appPath"
    | "chat"
    | "accumulatedAiMessages"
    | "deferredBuild"
    | "executionGuard"
    | "cancelledImplementerNames"
    | "managedKey"
    | "sendChunk"
    | "selectedModel"
    | "maxToolCallSteps"
    | "req"
    | "shouldWarnIfAttachmentUnread"
    | "fileEditTracker"
    | "buildMode"
    | "settings"
    | "warningMessages"
  >,
): Promise<boolean> {
  const {
    ctx,
    abortController,
    spawnedSubagentThreadIds,
    readOnly,
    planModeOnly,
    mutationTurnId,
    turn,
    placeholderMessageId,
    event,
    appPath,
    accumulatedAiMessages,
    deferredBuild,
    executionGuard,
    cancelledImplementerNames,
    managedKey,
    sendChunk,
    selectedModel,
    maxToolCallSteps,
    req,
    shouldWarnIfAttachmentUnread,
    fileEditTracker,
    buildMode,
    settings,
    warningMessages,
  } = bindings;

  const implementerThreadIds = ctx.spawnedImplementerThreadIds ?? [];
  const partialImplementerNames: string[] = [];
  if (abortController.signal.aborted) {
    await Promise.allSettled(
      spawnedSubagentThreadIds.map((threadId) =>
        cancelSubagent(ctx.chatId, threadId),
      ),
    );
  } else if (!readOnly && !planModeOnly) {
    const implementers = await waitForOwnedSubagentsAndSealTurn(
      ctx.chatId,
      implementerThreadIds,
      mutationTurnId,
      abortController.signal,
    );
    const unsuccessful = implementers.filter(
      (thread) => !isAcceptableImplementerJoinStatus(thread.status),
    );
    if (unsuccessful.length > 0) {
      const failureReport = buildImplementerFailureReport(unsuccessful);
      if (failureReport.telemetryProperties) {
        sendTelemetryEvent("local_agent:implementer_failed", {
          ...failureReport.telemetryProperties,
        });
      }
      throw new charehError(
        failureReport.displayMessage,
        charehErrorKind.Precondition,
      );
    }
    partialImplementerNames.push(
      ...implementers
        .filter((thread) => thread.status === "partial")
        .map((thread) => thread.taskName),
    );
  }

  // Handle cancellation paths where stream processing exits cleanly after abort.
  if (abortController.signal.aborted) {
    if (turn.rootMutationOwner)
      closeMutationActor(turn.rootMutationOwner.actorRunId);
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

  if (turn.modelRefused) {
    accumulatedAiMessages.push({
      role: "assistant",
      content: [{ type: "text", text: MODEL_REFUSAL_WARNING }],
    });
  }

  // Collect XML produced by post-turn side-effects (step-limit notice,
  // step-limit notices) so we can persist them into aiMessagesJson.
  // parseAiMessagesJson reads from aiMessagesJson when present and ignores
  // the message's `content` column, so anything appended only to fullResponse
  // would be invisible to subsequent agent turns.
  const postTurnXmlParts: string[] = [];
  if (
    deferredBuild &&
    !turn.modelAttemptedBuild &&
    ctx.workspaceMutated &&
    !hasIncompleteTodos(ctx.todos) &&
    !turn.modelRefused &&
    !abortController.signal.aborted &&
    !executionGuard.stalled &&
    partialImplementerNames.length === 0 &&
    cancelledImplementerNames.length === 0 &&
    !shouldStopAfterAppBlueprintWrite(ctx)
  ) {
    try {
      const result = await deferredBuild(
        {},
        {
          toolCallId: `deferred-production-build-${placeholderMessageId}`,
          messages: [],
          abortSignal: abortController.signal,
        },
      );
      const outcome =
        typeof result === "string" ? result : JSON.stringify(result);
      if (outcome)
        postTurnXmlParts.push(
          `<chareh-status title="اعتبارسنجی نهایی">${escapeXmlContent(outcome.slice(0, 1000))}</chareh-status>`,
        );
    } catch (error) {
      logger.warn("Deferred production build failed", error);
      postTurnXmlParts.push(
        '<chareh-status title="اعتبارسنجی نهایی" state="warning">ساخت نسخهٔ نهایی کامل نشد.</chareh-status>',
      );
    }
  }
  if (managedKey && executionGuard.stalled) {
    turn.hitStepLimit = true;
    const pausedBinding = await getManagedBinding(managedKey);
    if (pausedBinding?.runId)
      await managedJSON(`/runs/${pausedBinding.runId}/cancel`, {});
    const pausedReason =
      executionGuard.pauseReason === "uncertain_tool"
        ? "An interrupted operation may already have taken effect and was not repeated. Inspect the current project state before continuing."
        : "Repeated operations produced no new result. Changes have been preserved. Review the last tool result and continue with a different approach.";
    const stalledNotice = `<chareh-output type="warning" message="Execution paused">${pausedReason}</chareh-output>`;
    postTurnXmlParts.push(stalledNotice);
    turn.fullResponse += `\n\n${stalledNotice}`;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
  }

  const implementerOutcomeNotices = buildImplementerOutcomeNotices(
    partialImplementerNames,
    cancelledImplementerNames,
  );
  if (implementerOutcomeNotices.length > 0) {
    postTurnXmlParts.push(...implementerOutcomeNotices);
    turn.fullResponse += `\n\n${implementerOutcomeNotices.join("\n\n")}`;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
  }

  // Check if we hit the step limit and append a notice to the response
  if (
    selectedModel.provider !== MANAGED_PROVIDER &&
    turn.totalStepsExecuted >= maxToolCallSteps
  ) {
    turn.hitStepLimit = true;
    logger.info(
      `Chat ${req.chatId} hit step limit of ${maxToolCallSteps} steps`,
    );
    const stepLimitXml = `<chareh-step-limit steps="${turn.totalStepsExecuted}" limit="${maxToolCallSteps}">Automatically paused after ${turn.totalStepsExecuted} tool calls.</chareh-step-limit>`;
    postTurnXmlParts.push(stepLimitXml);
    turn.fullResponse += `\n\n${stepLimitXml}`;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
  }

  // Persist post-turn side-effects as a trailing assistant message so future
  // agent turns can see them via aiMessagesJson. Done before the
  // aiMessagesJson write below so step-limit info is captured even if
  // a later step (e.g. commit) throws.
  if (postTurnXmlParts.length > 0) {
    accumulatedAiMessages.push({
      role: "assistant",
      content: [{ type: "text", text: postTurnXmlParts.join("\n") }],
    });
  }

  if (
    !turn.modelRefused &&
    shouldWarnIfAttachmentUnread &&
    !turn.usedAttachmentAccessTool
  ) {
    const unreadAttachmentWarning =
      "Your model did not reference the attached file. If this was unintended, try a larger model or paste the contents inline.";
    const warningMessage = `\n\n<chareh-output type="warning" message="${escapeXmlAttr(unreadAttachmentWarning)}">${escapeXmlContent(unreadAttachmentWarning)}</chareh-output>`;
    turn.fullResponse += warningMessage;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
    sendTelemetryEvent("sandbox.tool.unused_with_attachment", {
      chatId: req.chatId,
      appId: ctx.appId,
    });
  }

  // Save the AI SDK messages for multi-turn tool call preservation
  try {
    const aiMessagesJson = getAiMessagesJsonIfWithinLimit(
      accumulatedAiMessages,
    );
    if (aiMessagesJson) {
      await db
        .update(messages)
        .set({ aiMessagesJson })
        .where(eq(messages.id, placeholderMessageId));
      turn.savedFinalAiMessages = true;
    }
  } catch (err) {
    logger.warn("Failed to save AI messages JSON:", err);
  }

  // In read-only and plan mode, skip commits
  if (!readOnly && !planModeOnly) {
    // Commit all changes
    const commitResult = await commitAllChanges(ctx, ctx.chatSummary);

    if (commitResult.commitHash) {
      await db
        .update(messages)
        .set({ commitHash: commitResult.commitHash })
        .where(eq(messages.id, placeholderMessageId));
    }
  }

  // Mark as approved (auto-approve for local-agent)
  await db
    .update(messages)
    .set({ approvalState: "approved" })
    .where(eq(messages.id, placeholderMessageId));

  // The turn's messages have settled; index them for chat search so they
  // are normally searchable by the next turn.
  scheduleChatSearchIndexing();

  // Send telemetry for files with multiple edit tool types
  for (const [filePath, counts] of Object.entries(fileEditTracker)) {
    const toolsUsed = Object.entries(counts).filter(([, count]) => count > 0);
    if (toolsUsed.length >= 2) {
      sendTelemetryEvent("local_agent:file_edit_retry", {
        filePath,
        ...counts,
      });
    }
  }

  const workspaceChanged =
    (ctx.mutationCount ?? 0) > 0 || ctx.workspaceMutated === true;
  // Successful MCP tools may have changed app files even though their
  // schemas do not tell چاره which tools are mutating. Preserve preview
  // refresh for that conservative case without treating it as sufficient
  // evidence to start an automatic Git review.
  const updatedFiles =
    !readOnly && !planModeOnly && (workspaceChanged || ctx.mcpToolRan === true);
  const reviewBarrierRequested =
    !buildMode &&
    workspaceChanged &&
    !turn.hitStepLimit &&
    ischarehProEnabled(settings) &&
    settings.enableAutoReview === true;

  // Send completion
  publishQueryInvalidations(
    [{ family: "chats" }, { family: "chat", chatId: req.chatId }],
    event.sender,
  );
  safeSend(event.sender, "chat:response:end", {
    chatId: req.chatId,
    invocationRef: req.invocationRef,
    streamId: req.streamId,
    updatedFiles,
    chatSummary: ctx.chatSummary,
    warningMessages:
      warningMessages.length > 0 ? [...new Set(warningMessages)] : undefined,
    pausePromptQueue: turn.hitStepLimit || reviewBarrierRequested || undefined,
    reviewBarrierRequested: reviewBarrierRequested || undefined,
    suppressAutoReview: buildMode || undefined,
  } satisfies ChatResponseEnd);

  if (managedKey) {
    if (
      !turn.hitStepLimit &&
      !abortController.signal.aborted &&
      (await getManagedBinding(managedKey))
    )
      await updateManagedBinding(managedKey, (binding) => ({
        ...binding!,
        settled: true,
      }));
    observeTask(
      managedKey,
      executionGuard.stalled ? "stalled" : "finished",
      executionGuard.stalled ? { error: executionGuard.pauseReason } : {},
    );
  }
  return true; // Success
}
