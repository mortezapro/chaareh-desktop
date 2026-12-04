import { runAgentPass } from "./agent_generation_pass";

import {
  shouldStopAfterAppBlueprintWrite,
  stepOnlyCalledTool,
  buildExplorerSynthesisMessage,
  shouldRunTodoFollowUpPass,
} from "./agent_stream_policy";

import { ModelMessage } from "ai";
import log from "electron-log";

import { buildProjectEvidenceReference } from "./project_evidence";
import { readFileTool } from "./tools/read_file";
import { runBuildTool } from "./tools/run_build";
import { getToolConsent } from "./tools/tool_invocation";

import { getMaxTokens, getTemperature } from "@/ipc/utils/token_utils";

import { waitForSubagents } from "./subagents/subagent_manager";

import {
  injectMessagesAtPositions,
  buildTodoReminderMessage,
  hasIncompleteTodos,
  formatTodoSummary,
} from "./prepare_step_utils";

import { setChatSummaryTool } from "./tools/set_chat_summary";
import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function runAgentGeneration(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "settings"
    | "turn"
    | "messageHistory"
    | "managedKey"
    | "messageOverride"
    | "registeredToolNames"
    | "appPath"
    | "req"
    | "abortController"
    | "readOnly"
    | "planModeOnly"
    | "agentTools"
    | "projectMemoryContext"
    | "optimizeContext"
    | "policy"
    | "normalizeToolCallIdsForTarget"
    | "modelClient"
    | "charehRequestId"
    | "chat"
    | "selectedModel"
    | "systemPrompt"
    | "allTools"
    | "maxToolCallSteps"
    | "executionGuard"
    | "ctx"
    | "maybePerformPendingCompaction"
    | "placeholderMessageId"
    | "referencedApps"
    | "allInjectedMessages"
    | "persistCompactionFallback"
    | "pendingUserMessages"
    | "evaluateContext"
    | "managedToolNames"
    | "originalSystemPrompt"
    | "buildMode"
    | "contextStartedAt"
    | "commitToolXml"
    | "sendChunk"
    | "sendPreview"
    | "spawnedSubagentThreadIds"
    | "spawnedImplementerThreadIds"
    | "deliveredExplorerThreadIds"
    | "synthesizedExplorerThreadIds"
  >,
) {
  const {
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
  } = bindings;
  const maxOutputTokens = await getMaxTokens(settings.selectedModel);
  const temperature = await getTemperature(settings.selectedModel);

  // Run one or more generation passes. If the model emits a chat message while
  // there are still incomplete todos, we append a reminder and do another pass.
  const maxTodoFollowUpLoops = 1;
  turn.todoFollowUpLoops = 0;
  turn.hasInjectedPlanningQuestionnaireReflection = false;
  turn.currentMessageHistory = messageHistory;
  // These messages never enter the DB transcript used by compaction.
  // Keep Explorer evidence and active follow-up instructions in live history.
  const turnOnlyBaseMessages: ModelMessage[] = [];
  const legacyMemoryMessages = new WeakSet<ModelMessage>();
  const projectEvidenceStartedAt = Date.now();
  const projectEvidence =
    !(
      process.env.CHAREH_LIVE_BENCHMARK === "1" &&
      process.env.BENCHMARK_DISABLE_EVIDENCE === "1"
    ) &&
    managedKey &&
    !messageOverride &&
    registeredToolNames.has("read_file") &&
    getToolConsent(readFileTool) === "always"
      ? await buildProjectEvidenceReference({
          appPath,
          request: req.prompt,
          selectedPaths: req.selectedComponents?.flatMap((component) =>
            component.kind === "dom" ? [] : [component.relativePath],
          ),
          signal: abortController.signal,
        }).catch(() => undefined)
      : undefined;
  const projectEvidenceMs = Date.now() - projectEvidenceStartedAt;
  const deferredBuild =
    managedKey &&
    !messageOverride &&
    !readOnly &&
    !planModeOnly &&
    req.prompt.trimEnd().endsWith("\n/verify build") &&
    registeredToolNames.has("run_build") &&
    getToolConsent(runBuildTool) === "always"
      ? agentTools.run_build?.execute
      : undefined;
  turn.modelAttemptedBuild = false;
  const injectProjectReferences = (history: ModelMessage[]) => {
    const references: ModelMessage[] = [];
    if (projectMemoryContext && !(optimizeContext && policy.stage >= 4)) {
      const memoryMessage: ModelMessage = {
        role: "user",
        content: projectMemoryContext,
      };
      legacyMemoryMessages.add(memoryMessage);
      references.push(memoryMessage);
    }
    if (projectEvidence)
      references.push({ role: "user", content: projectEvidence });
    if (deferredBuild)
      references.push({
        role: "user",
        content:
          "The desktop will run the explicitly requested /verify build after successful edits and display the result. Finish the edits without calling run_build. Leave the production build status pending in your response.",
      });
    if (references.length === 0) return;
    // Variable state follows the stable system prefix and historical context.
    // Reinsert it after compaction; never persist it as a user instruction.
    let latestUserIndex = -1;
    for (let index = history.length - 1; index >= 0; index--) {
      if (history[index].role === "user") {
        latestUserIndex = index;
        break;
      }
    }
    history.splice(
      latestUserIndex < 0 ? history.length : latestUserIndex,
      0,
      ...references,
    );
  };
  injectProjectReferences(messageHistory);

  const accumulatedAiMessages: ModelMessage[] = [];
  turn.usedAttachmentAccessTool = false;
  // Track total steps across all passes to detect step limit
  turn.totalStepsExecuted = 0;
  turn.hitStepLimit = false;
  turn.modelRefused = false;

  // If there are persisted todos from a previous turn, inject a synthetic
  // user message so the LLM is aware of them. Inserted BEFORE the user's
  // current message so the user's actual request is the last thing the LLM
  // reads, giving it natural priority over stale todos.
  if (
    !messageOverride &&
    !readOnly &&
    !planModeOnly &&
    turn.persistedTodos.length > 0 &&
    hasIncompleteTodos(turn.persistedTodos)
  ) {
    const incompleteTodos = turn.persistedTodos.filter(
      (t) => t.status === "pending" || t.status === "in_progress",
    );
    const todoSummary = formatTodoSummary(incompleteTodos);
    const syntheticMessage: ModelMessage = {
      role: "user",
      content: [
        {
          type: "text",
          text: `[System] You have unfinished todos from your previous turn:\n${todoSummary}\n\nThe user's next message is their current request. If their request relates to these todos, continue working on them. If their request is about something different, discard these old todos by calling update_todos with merge=false and an empty list, then focus entirely on the user's new request.`,
        },
      ],
    };
    turn.persistedTodoNotice = syntheticMessage;
    // Insert before the last message (the user's current message) so the
    // user's intent is the final thing the LLM sees.
    const insertIndex = Math.max(0, turn.currentMessageHistory.length - 1);
    turn.currentMessageHistory = [
      ...turn.currentMessageHistory.slice(0, insertIndex),
      syntheticMessage,
      ...turn.currentMessageHistory.slice(insertIndex),
    ];
  }

  while (!abortController.signal.aborted) {
    const pass = await runAgentPass({
      turn,
      abortController,
      normalizeToolCallIdsForTarget,
      modelClient,
      charehRequestId,
      selectedModel,
      maxOutputTokens,
      temperature,
      systemPrompt,
      allTools,
      maxToolCallSteps,
      executionGuard,
      ctx,
      planModeOnly,
      messageOverride,
      settings,
      maybePerformPendingCompaction,
      placeholderMessageId,
      referencedApps,
      agentTools,
      registeredToolNames,
      turnOnlyBaseMessages,
      injectProjectReferences,
      allInjectedMessages,
      accumulatedAiMessages,
      persistCompactionFallback,
      pendingUserMessages,
      req,
      evaluateContext,
      managedToolNames,
      policy,
      originalSystemPrompt,
      appPath,
      projectMemoryContext,
      legacyMemoryMessages,
      readOnly,
      buildMode,
      projectEvidence,
      projectEvidenceMs,
      optimizeContext,
      managedKey,
      contextStartedAt,
      commitToolXml,
      sendChunk,
      sendPreview,
      get chat() {
        return bindings.chat;
      },
    });

    if (abortController.signal.aborted) {
      break;
    }

    if (turn.modelRefused) {
      break;
    }

    // Track total steps for step limit detection
    turn.totalStepsExecuted += pass.steps.length;

    if (pass.responseMessages.length > 0 || allInjectedMessages.length > 0) {
      // For mid-turn compaction, slice off pre-compaction messages
      const responseTail =
        turn.compactedMidTurn && turn.postMidTurnCompactionStartStep !== null
          ? (() => {
              // stepNumber is 0-indexed (from AI SDK: stepNumber = steps.length).
              // We want the step just before compaction to determine how many
              // response messages to skip (they belong to pre-compaction context).
              const prevStepMessages =
                pass.steps[turn.postMidTurnCompactionStartStep - 1]?.response
                  ?.messages;
              if (!prevStepMessages) {
                logger.warn(
                  `No step data found at index ${turn.postMidTurnCompactionStartStep - 1} for mid-turn compaction slicing; persisting all messages`,
                );
              }
              return pass.responseMessages.slice(prevStepMessages?.length ?? 0);
            })()
          : pass.responseMessages;
      const discardedMessageCount =
        pass.responseMessages.length - responseTail.length;
      const messagesToAccumulate = injectMessagesAtPositions(
        responseTail,
        allInjectedMessages.map((injection) => ({
          ...injection,
          insertAtIndex: Math.max(
            0,
            injection.insertAtIndex -
              pass.injectionBaseMessageCount -
              discardedMessageCount,
          ),
        })),
      );
      allInjectedMessages.length = 0;
      accumulatedAiMessages.push(...responseTail);
      turn.currentMessageHistory = [
        ...turn.currentMessageHistory,
        ...messagesToAccumulate,
      ];
    }

    // Check if the model ended with text only (no tool calls in the final step).
    // set_chat_summary is metadata, so a summary-only final step should not
    // suppress the todo safety follow-up when the pass already produced text.
    // This is more reliable than passProducedChatText which is set on any text-delta
    // during the stream (including preambles before tool calls).
    const lastStep =
      pass.steps.length > 0 ? pass.steps[pass.steps.length - 1] : null;
    const passEndedWithText =
      pass.passProducedChatText &&
      (!lastStep ||
        lastStep.toolCalls.length === 0 ||
        stepOnlyCalledTool(lastStep, setChatSummaryTool.name));

    // A successful blueprint write owns the end of this user turn. Do not
    // start Explorer synthesis or todo follow-up passes against an
    // unapproved blueprint.
    if (shouldStopAfterAppBlueprintWrite(ctx)) {
      break;
    }

    const unsynthesizedThreadIds = spawnedSubagentThreadIds.filter(
      (threadId) =>
        !spawnedImplementerThreadIds.includes(threadId) &&
        !deliveredExplorerThreadIds.includes(threadId) &&
        !synthesizedExplorerThreadIds.has(threadId),
    );
    if (unsynthesizedThreadIds.length > 0) {
      const explorers = await waitForSubagents(
        ctx.chatId,
        unsynthesizedThreadIds,
        abortController.signal,
      );
      for (const explorer of explorers) {
        synthesizedExplorerThreadIds.add(explorer.id);
      }
      const synthesisMessage: ModelMessage = {
        role: "user",
        content: [
          {
            type: "text",
            text: buildExplorerSynthesisMessage(explorers),
          },
        ],
      };
      turn.persistedTodoNotice = undefined;
      turnOnlyBaseMessages.push(synthesisMessage);
      turn.currentMessageHistory = [
        ...turn.currentMessageHistory,
        synthesisMessage,
      ];
      logger.info(
        `Starting mandatory Explorer synthesis pass for chat ${req.chatId}`,
      );
      continue;
    }

    if (
      executionGuard.stalled ||
      !shouldRunTodoFollowUpPass({
        readOnly,
        planModeOnly,
        passEndedWithText,
        todos: ctx.todos,
        todoFollowUpLoops: turn.todoFollowUpLoops,
        maxTodoFollowUpLoops,
      })
    ) {
      break;
    }

    turn.todoFollowUpLoops += 1;
    const reminderText = buildTodoReminderMessage(ctx.todos);
    const reminderMessage: ModelMessage = {
      role: "user",
      content: [{ type: "text", text: reminderText }],
    };
    turn.persistedTodoNotice = undefined;
    turnOnlyBaseMessages.push(reminderMessage);
    turn.currentMessageHistory = [
      ...turn.currentMessageHistory,
      reminderMessage,
    ];
    // Note: Do NOT push reminderMessage to accumulatedAiMessages.
    // It is a synthetic message that should not be persisted to aiMessagesJson,
    // as it would pollute future conversation history with stale todo state.
    logger.info(
      `Starting todo follow-up pass ${turn.todoFollowUpLoops}/${maxTodoFollowUpLoops} for chat ${req.chatId}`,
    );
  }

  return { deferredBuild, accumulatedAiMessages };
}
