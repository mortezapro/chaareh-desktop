import type { IpcMainInvokeEvent } from "electron";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { DEFAULT_MAX_TOOL_CALL_STEPS } from "@/constants/settings_constants";
import type { ChatStreamParams } from "@/ipc/types";
import { managedTaskKey } from "@/ipc/services/managed_task_store";
import { activateTask, observeTask } from "@/ipc/services/task_observations";
import { MANAGED_PROVIDER } from "@/ipc/utils/managed_ai";
import {
  normalizeModelSelection,
  resolveDefaultModelSelection,
} from "@/ipc/utils/model_effort";
import { safeSend } from "@/ipc/utils/safe_sender";
import {
  ischarehProEnabled,
  isBasicAgentMode,
  type ModelSelection,
  type UserSettings,
} from "@/lib/schemas";
import { readSettings } from "@/main/settings";
import { getcharehAppPath } from "@/paths/paths";
import { appendCancelledResponseNotice } from "@/shared/chatCancellation";
import { prepareAgentTools } from "./agent_turn_setup";
import { prepareAgentContext } from "./agent_context_setup";
import { runAgentGeneration } from "./agent_generation";
import { completeAgentTurn } from "./agent_turn_completion";
import { failAgentTurn, settleAgentTurn } from "./agent_turn_cleanup";
import { createAgentTurnOutput } from "./agent_turn_output";
import {
  performPendingAgentCompaction,
  type PendingAgentCompactionOptions,
} from "./agent_turn_compaction";
import {
  loadLocalAgentChat,
  type LocalAgentChat,
} from "./agent_turn_persistence";
import { createLocalAgentTurnState } from "./agent_turn_state";
import type { LocalAgentStreamOptions } from "./agent_turn_options";
import { getMidTurnCompactionSummaryIds } from "./agent_stream_history";
import { ExecutionProgressGuard } from "./task_execution";
import type { UserMessageContentPart } from "./tools/types";
import type { InjectedMessage } from "./prepare_step_utils";

export { buildChatMessageHistory } from "./agent_stream_history";
export {
  shouldStopAfterAppBlueprintWrite,
  hasCompletedAppBlueprintQuestionnaire,
  buildImplementerOutcomeNotices,
  buildExplorerSynthesisMessage,
} from "./agent_stream_policy";

/** Orchestrate one local-agent turn, including retries, compaction, and finalization. */
export async function handleLocalAgentStream(
  event: IpcMainInvokeEvent,
  req: ChatStreamParams,
  abortController: AbortController,
  {
    placeholderMessageId,
    systemPrompt,
    charehRequestId,
    readOnly = false,
    planModeOnly = false,
    messageOverride,
    settingsOverride,
    modelSelectionOverride,
    freeModelMode,
    toolProfile = "agent",
    preCommitHookAvailable = false,
    referencedApps = [],
    currentTurnHasOnDiskAttachment,
    refreshImplementerContext,
    implementerFallbackSystemPrompt,
  }: LocalAgentStreamOptions,
): Promise<boolean> {
  const turn = createLocalAgentTurnState();
  const storedSettings = settingsOverride ?? readSettings();
  const buildMode = toolProfile === "build";
  let settings: UserSettings = storedSettings;
  let selectedModel: ModelSelection;
  const maxToolCallSteps =
    settings.maxToolCallSteps ?? DEFAULT_MAX_TOOL_CALL_STEPS;
  turn.fullResponse = "";
  turn.streamingPreview = ""; // Temporary preview for current tool, not persisted
  turn.streamingPreviewToolCallId = null;
  const {
    hiddenMessageIdsForStreaming,
    persistCompactionFallback,
    sendChunk,
    sendPreview,
    commitToolXml,
    appendInlineCompactionToTurn,
  } = createAgentTurnOutput({
    event,
    req,
    placeholderMessageId,
    turn,
    getChat: () => chat,
  });

  // Check Pro status or Basic Agent mode
  // Basic Agent mode allows non-Pro users with quota (quota check is done in chat_stream_handlers)
  // Read-only mode (ask mode) is allowed for all users without Pro
  if (
    !buildMode &&
    !readOnly &&
    !planModeOnly &&
    !ischarehProEnabled(settings) &&
    !isBasicAgentMode(settings)
  ) {
    const errorMessage =
      referencedApps.length > 0
        ? "Referencing other apps (@app:Name) in local-agent mode requires چاره Pro. Please enable چاره Pro in Settings → Pro."
        : "Agent v2 requires چاره Pro. Please enable چاره Pro in Settings → Pro.";
    safeSend(event.sender, "chat:response:error", {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      error: errorMessage,
    });
    return false;
  }

  const loadChat = () => loadLocalAgentChat(req.chatId);

  // Get the chat and app — may be re-queried after compaction
  const initialChat = await loadChat();

  if (!initialChat || !initialChat.app) {
    throw new charehError(
      `Chat not found: ${req.chatId}`,
      charehErrorKind.NotFound,
    );
  }

  let chat: LocalAgentChat = initialChat as LocalAgentChat;
  selectedModel = modelSelectionOverride
    ? await normalizeModelSelection(modelSelectionOverride)
    : chat.modelSelection
      ? await normalizeModelSelection(chat.modelSelection)
      : await resolveDefaultModelSelection(storedSettings);
  settings = { ...storedSettings, selectedModel };

  for (const id of getMidTurnCompactionSummaryIds(chat.messages)) {
    hiddenMessageIdsForStreaming.add(id);
  }

  const appPath = getcharehAppPath(chat.app.path);

  const maybePerformPendingCompaction = (
    options?: PendingAgentCompactionOptions,
  ) =>
    performPendingAgentCompaction(options, {
      settings,
      event,
      req,
      appPath,
      charehRequestId,
      abortController,
      get chat() {
        return chat;
      },
      set chat(next) {
        chat = next;
      },
      loadChat,
      hiddenMessageIdsForStreaming,
      turn,
      sendChunk,
      appendInlineCompactionToTurn,
    });

  // Check if compaction is pending and enabled before processing the message
  await maybePerformPendingCompaction();

  if (abortController.signal.aborted) {
    await db
      .update(messages)
      .set({
        content: appendCancelledResponseNotice(turn.fullResponse ?? ""),
      })
      .where(eq(messages.id, placeholderMessageId));
    return false;
  }

  // Send initial message update. Routed through sendChunk so lastSentRef
  // stays in sync automatically (same as every other full-messages send).
  sendChunk(turn.fullResponse, { fullMessages: true });

  // Track pending user messages to inject after tool results
  const pendingUserMessages: UserMessageContentPart[][] = [];
  // Store injected messages with their insertion index to re-inject at the same spot each step
  const allInjectedMessages: InjectedMessage[] = [];
  const warningMessages: string[] = [];
  // Snapshot of todos persisted by a previous turn. Declared outside the try so
  // the cancellation handler in `catch` can roll back to this pre-turn state.
  turn.persistedTodos = [];
  const spawnedSubagentThreadIds: string[] = [];
  const spawnedImplementerThreadIds: string[] = [];
  const cancelledImplementerNames: string[] = [];
  const deliveredExplorerThreadIds: string[] = [];
  const synthesizedExplorerThreadIds = new Set<string>();
  const mutationTurnId = `local-agent-turn:${placeholderMessageId}`;

  const managedKey =
    selectedModel.provider === MANAGED_PROVIDER
      ? await managedTaskKey(chat.id)
      : undefined;
  const finishTask = managedKey ? activateTask(managedKey) : undefined;
  const executionGuard = new ExecutionProgressGuard();
  if (managedKey) observeTask(managedKey, "preparing", { completedTools: 0 });

  try {
    const {
      ctx,
      fileEditTracker,
      modelClient,
      normalizeToolCallIdsForTarget,
      agentTools,
      mcpToolsForRegistration,
    } = await prepareAgentTools({
      settings,
      selectedModel,
      turn,
      appPath,
      get chat() {
        return chat;
      },
      readOnly,
      planModeOnly,
      event,
      referencedApps,
      freeModelMode,
      mutationTurnId,
      placeholderMessageId,
      req,
      spawnedSubagentThreadIds,
      spawnedImplementerThreadIds,
      cancelledImplementerNames,
      deliveredExplorerThreadIds,
      charehRequestId,
      refreshImplementerContext,
      implementerFallbackSystemPrompt,
      preCommitHookAvailable,
      buildMode,
      sendPreview,
      commitToolXml,
      sendChunk,
      abortController,
      pendingUserMessages,
      warningMessages,
      toolProfile,
    });
    const preparedContext = await prepareAgentContext({
      managedKey,
      messageOverride,
      systemPrompt,
      agentTools,
      mcpToolsForRegistration,
      get chat() {
        return chat;
      },
      readOnly,
      planModeOnly,
      placeholderMessageId,
      executionGuard,
      ctx,
      turn,
      currentTurnHasOnDiskAttachment,
      referencedApps,
    });
    systemPrompt = preparedContext.systemPrompt;
    const {
      policy,
      evaluateContext,
      optimizeContext,
      originalSystemPrompt,
      allTools,
      managedToolNames,
      projectMemoryContext,
      registeredToolNames,
      contextStartedAt,
      messageHistory,
      shouldWarnIfAttachmentUnread,
    } = preparedContext;
    const { deferredBuild, accumulatedAiMessages } = await runAgentGeneration({
      settings,
      turn,
      messageHistory,
      managedKey,
      messageOverride,
      registeredToolNames,
      appPath,
      req,
      abortController,
      readOnly,
      planModeOnly,
      agentTools,
      projectMemoryContext,
      optimizeContext,
      policy,
      normalizeToolCallIdsForTarget,
      modelClient,
      charehRequestId,
      get chat() {
        return chat;
      },
      selectedModel,
      systemPrompt,
      allTools,
      maxToolCallSteps,
      executionGuard,
      ctx,
      maybePerformPendingCompaction,
      placeholderMessageId,
      referencedApps,
      allInjectedMessages,
      persistCompactionFallback,
      pendingUserMessages,
      evaluateContext,
      managedToolNames,
      originalSystemPrompt,
      buildMode,
      contextStartedAt,
      commitToolXml,
      sendChunk,
      sendPreview,
      spawnedSubagentThreadIds,
      spawnedImplementerThreadIds,
      deliveredExplorerThreadIds,
      synthesizedExplorerThreadIds,
    });
    return await completeAgentTurn({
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
      get chat() {
        return chat;
      },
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
    });
  } catch (error) {
    return await failAgentTurn(error, {
      managedKey,
      turn,
      req,
      abortController,
      spawnedSubagentThreadIds,
      placeholderMessageId,
      event,
      appPath,
      get chat() {
        return chat;
      },
      warningMessages,
    });
  } finally {
    await settleAgentTurn({
      turn,
      placeholderMessageId,
      mutationTurnId,
      persistCompactionFallback,
      sendPreview,
      finishTask,
    });
  }
}

export { clearPendingLocalAgentInputsForChat } from "./agent_turn_inputs";
