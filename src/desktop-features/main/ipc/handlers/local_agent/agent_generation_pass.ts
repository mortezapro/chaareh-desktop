import { prepareAgentStep } from "./agent_step_preparation";
import { finishAgentStep } from "./agent_step_completion";
import { finishAgentUsage } from "./agent_usage_completion";
import { consumeAgentStream } from "./agent_stream_consumption";
import { cleanupStreamingEntry } from "./agent_tool_streaming";
import {
  createLocalAgentPassState,
  createLocalAgentAttemptState,
} from "./agent_turn_state";
import { shouldStopAfterAppBlueprintWrite } from "./agent_stream_policy";
import {
  MAX_TERMINATED_STREAM_RETRIES,
  STREAM_RETRY_BASE_DELAY_MS,
  buildTerminatedRetryContinuationInstruction,
  unwrapStreamError,
  getErrorMessage,
  isTerminatedStreamError,
  shouldRetryTransientStreamError,
  delay,
} from "./agent_stream_errors";
import { MANAGED_PROVIDER } from "@/ipc/utils/managed_ai";
import { streamText, stepCountIs, hasToolCall } from "ai";
import log from "electron-log";

import {
  cancelOrphanedBaseStream,
  fastTextOutput,
} from "@/ipc/utils/stream_text_utils";

import {
  getProviderOptions,
  getAiHeaders,
  chareh_INTERNAL_REQUEST_ID_HEADER,
} from "@/ipc/utils/provider_options";

import { sendTelemetryEvent } from "@/ipc/utils/telemetry";

import { sanitizeToolCallTranscript } from "@/ipc/utils/ai_messages_utils";
import { addIntegrationTool } from "./tools/add_integration";
import { writePlanTool } from "./tools/write_plan";
import { exitPlanTool } from "./tools/exit_plan";
import {
  type RetryReplayEvent,
  maybeAppendRetryReplayForRetry,
} from "./retry_replay_utils";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
/** Run one generation pass, retaining its replay base across bounded retries. */
export async function runAgentPass(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "turn"
    | "abortController"
    | "normalizeToolCallIdsForTarget"
    | "modelClient"
    | "charehRequestId"
    | "selectedModel"
    | "maxOutputTokens"
    | "temperature"
    | "systemPrompt"
    | "allTools"
    | "maxToolCallSteps"
    | "executionGuard"
    | "ctx"
    | "planModeOnly"
    | "messageOverride"
    | "settings"
    | "maybePerformPendingCompaction"
    | "placeholderMessageId"
    | "referencedApps"
    | "agentTools"
    | "registeredToolNames"
    | "turnOnlyBaseMessages"
    | "injectProjectReferences"
    | "allInjectedMessages"
    | "accumulatedAiMessages"
    | "persistCompactionFallback"
    | "pendingUserMessages"
    | "req"
    | "evaluateContext"
    | "managedToolNames"
    | "policy"
    | "originalSystemPrompt"
    | "appPath"
    | "projectMemoryContext"
    | "legacyMemoryMessages"
    | "readOnly"
    | "buildMode"
    | "projectEvidence"
    | "projectEvidenceMs"
    | "optimizeContext"
    | "managedKey"
    | "contextStartedAt"
    | "commitToolXml"
    | "sendChunk"
    | "sendPreview"
    | "chat"
  >,
) {
  const {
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
  } = bindings;

  // Reset mid-turn compaction state at the start of each pass.
  // These flags track compaction within a single pass and must not persist
  // across passes (e.g., todo follow-up passes).
  turn.compactedMidTurn = false;
  turn.compactionFailedMidTurn = false;
  turn.compactBeforeNextStep = false;
  turn.postMidTurnCompactionStartStep = null;

  const pass = createLocalAgentPassState();
  pass.passProducedChatText = false;
  pass.responseMessages = [];
  pass.steps = [];
  pass.terminatedRetryCount = 0;
  pass.needsContinuationInstruction = false;
  pass.injectionBaseMessageCount = 0;

  // Retry loop: if the stream terminates with a transient error, captured text/tool events are replayed into message history, a continuation instruction is appended, and the stream is re-opened.
  while (!abortController.signal.aborted) {
    const attempt = createLocalAgentAttemptState();
    const retryReplayEvents: RetryReplayEvent[] = [];
    turn.activeRetryReplayEvents = retryReplayEvents;
    // Keep the stored history and its compaction boundary in the same
    // canonical shape as the initial messages passed to the AI SDK. The
    // sanitizer can merge split tool-result messages or remove orphaned
    // messages, so a count taken before sanitization can skip generated
    // in-flight messages during mid-turn compaction.
    turn.currentMessageHistory = sanitizeToolCallTranscript(
      turn.currentMessageHistory,
    );
    const attemptMessages = pass.needsContinuationInstruction
      ? [
          ...turn.currentMessageHistory,
          buildTerminatedRetryContinuationInstruction(),
        ]
      : turn.currentMessageHistory;
    const sanitizedAttemptMessages = normalizeToolCallIdsForTarget(
      sanitizeToolCallTranscript(attemptMessages),
    );
    // streamText rebuilds every step from this immutable initial base plus
    // cumulative responses. prepareStep overrides do not update that base.
    const attemptBaseMessageCount = sanitizedAttemptMessages.length;
    pass.injectionBaseMessageCount = attemptBaseMessageCount;

    // Step numbers restart on a retry; prior replay is already in the base.
    turn.postMidTurnCompactionStartStep = null;
    const attemptToolInputIds = new Set<string>();
    const invalidToolCallIds = new Set<string>();
    const rejectedToolCallIds = new Set<string>();
    const validatedToolCallIds = new Set<string>();
    const completedToolXmlByCallId = new Map<string, string>();
    const cleanupAttemptToolStreamingEntries = () => {
      for (const toolCallId of attemptToolInputIds) {
        cleanupStreamingEntry(toolCallId);
      }
      attemptToolInputIds.clear();
    };
    const responseBeforeAttempt = turn.fullResponse;

    try {
      const streamResult = streamText({
        output: fastTextOutput(),
        model: modelClient.model,
        headers: {
          ...getAiHeaders({
            builtinProviderId: modelClient.builtinProviderId,
          }),
          [chareh_INTERNAL_REQUEST_ID_HEADER]: charehRequestId,
        },
        providerOptions: getProviderOptions({
          charehAppId: bindings.chat.app.id,
          charehChatId: bindings.chat.id,
          charehRequestId,
          charehDisableFiles: true, // Local agent uses tools, not file injection
          files: [],
          mentionedAppsCodebases: [],
          builtinProviderId: modelClient.builtinProviderId,
          reasoningEffortProviderId: modelClient.reasoningEffortProviderId,
          modelSelection: selectedModel,
        }),
        maxOutputTokens,
        temperature,
        maxRetries: 2,
        system: systemPrompt,
        messages: sanitizedAttemptMessages,
        tools: allTools,
        stopWhen: [
          ...(selectedModel.provider === MANAGED_PROVIDER
            ? []
            : [stepCountIs(maxToolCallSteps)]),
          () => executionGuard.stalled,
          // Stop after the integration tool so the next stream is started
          // with a freshly built system prompt that includes the new
          // database connection context. The frontend auto-triggers a hidden
          // continuation message once the user clicks Continue.
          hasToolCall(addIntegrationTool.name),
          // End the turn only after the blueprint was persisted. A rejected
          // initial call (for example, before a successful questionnaire)
          // must leave room for the model to correct itself. After success,
          // approval may rename the app folder, so the renderer starts a
          // fresh turn with a refreshed ctx.
          () => shouldStopAfterAppBlueprintWrite(ctx),
          // In plan mode, also stop after writing a plan or exiting plan mode.
          ...(planModeOnly
            ? [hasToolCall(writePlanTool.name), hasToolCall(exitPlanTool.name)]
            : []),
        ],
        abortSignal: abortController.signal,
        // Inject pending user messages (e.g., images from web_crawl) between steps
        // We must re-inject all accumulated messages each step because the AI SDK
        // doesn't persist dynamically injected messages in its internal state.
        // We track the insertion index so messages appear at the same position each step.
        prepareStep: async (options) => {
          return prepareAgentStep(options, {
            messageOverride,
            turn,
            settings,
            maybePerformPendingCompaction,
            get chat() {
              return bindings.chat;
            },
            placeholderMessageId,
            referencedApps,
            agentTools,
            registeredToolNames,
            ctx,
            turnOnlyBaseMessages,
            injectProjectReferences,
            attempt,
            pass,
            attemptBaseMessageCount,
            allInjectedMessages,
            accumulatedAiMessages,
            retryReplayEvents,
            persistCompactionFallback,
            pendingUserMessages,
            req,
            normalizeToolCallIdsForTarget,
            evaluateContext,
            managedToolNames,
            policy,
            originalSystemPrompt,
            appPath,
            projectMemoryContext,
            legacyMemoryMessages,
            allTools,
            charehRequestId,
            planModeOnly,
            readOnly,
            buildMode,
            selectedModel,
            systemPrompt,
            projectEvidence,
            projectEvidenceMs,
            optimizeContext,
            managedKey,
          });
        },
        onStepFinish: async (step) => {
          return finishAgentStep(step, {
            turn,
            evaluateContext,
            managedKey,
            charehRequestId,
            policy,
            contextStartedAt,
            accumulatedAiMessages,
            placeholderMessageId,
            pendingUserMessages,
            planModeOnly,
            req,
            settings,
          });
        },
        onFinish: async (response) => {
          return finishAgentUsage(response, { placeholderMessageId });
        },
        onError: (error: any) => {
          const normalizedError = unwrapStreamError(error);
          attempt.streamErrorFromCallback = normalizedError;
          logger.error(
            "Local agent stream error:",
            getErrorMessage(normalizedError),
          );
        },
      });

      // Read .fullStream now (not lazily) so the SDK's `teeStream()`
      // runs synchronously, then cancel the orphaned tee branch
      // before any chunks are pumped. See `cancelOrphanedBaseStream`
      // for the underlying SDK behavior and why this is required.
      const fullStream = streamResult.fullStream;
      cancelOrphanedBaseStream(streamResult);

      await consumeAgentStream({
        attempt,
        fullStream,
        abortController,
        req,
        turn,
        responseBeforeAttempt,
        pass,
        attemptToolInputIds,
        registeredToolNames,
        ctx,
        validatedToolCallIds,
        commitToolXml,
        rejectedToolCallIds,
        completedToolXmlByCallId,
        invalidToolCallIds,
        retryReplayEvents,
        placeholderMessageId,
        sendChunk,
        sendPreview,
      });
      if (abortController.signal.aborted) {
        break;
      }

      if (turn.modelRefused) {
        pass.responseMessages = [];
        pass.steps = [];
        break;
      }

      const streamError =
        attempt.streamErrorFromIteration ?? attempt.streamErrorFromCallback;
      if (streamError) {
        if (
          shouldRetryTransientStreamError({
            error: streamError,
            retryCount: pass.terminatedRetryCount,
            aborted: abortController.signal.aborted,
          })
        ) {
          maybeAppendRetryReplayForRetry({
            retryReplayEvents,
            currentMessageHistoryRef: turn.currentMessageHistory,
            accumulatedAiMessagesRef: accumulatedAiMessages,
            onCurrentMessageHistoryUpdate: (next) =>
              (turn.currentMessageHistory = next),
          });
          allInjectedMessages.length = 0;
          pass.terminatedRetryCount += 1;
          pass.needsContinuationInstruction = true;
          const retryDelayMs =
            STREAM_RETRY_BASE_DELAY_MS * pass.terminatedRetryCount;
          sendTelemetryEvent("local_agent:terminated_stream_retry", {
            chatId: req.chatId,
            charehRequestId,
            retryCount: pass.terminatedRetryCount,
            error: String(streamError),
            phase: "stream_iteration",
          });
          logger.warn(
            `Transient stream termination for chat ${req.chatId}; retrying pass (${pass.terminatedRetryCount}/${MAX_TERMINATED_STREAM_RETRIES}) after ${retryDelayMs}ms`,
          );
          await delay(retryDelayMs);
          continue;
        }
        sendTelemetryEvent("local_agent:terminated_stream_retries_exhausted", {
          chatId: req.chatId,
          charehRequestId,
          retryCount: pass.terminatedRetryCount,
          error: String(streamError),
          phase: "stream_iteration",
        });
        throw streamError;
      }

      try {
        const response = await streamResult.response;
        pass.steps = (await streamResult.steps) ?? [];
        pass.responseMessages = response.messages;
      } catch (err) {
        if (
          shouldRetryTransientStreamError({
            error: err,
            retryCount: pass.terminatedRetryCount,
            aborted: abortController.signal.aborted,
          })
        ) {
          maybeAppendRetryReplayForRetry({
            retryReplayEvents,
            currentMessageHistoryRef: turn.currentMessageHistory,
            accumulatedAiMessagesRef: accumulatedAiMessages,
            onCurrentMessageHistoryUpdate: (next) =>
              (turn.currentMessageHistory = next),
          });
          allInjectedMessages.length = 0;
          pass.terminatedRetryCount += 1;
          pass.needsContinuationInstruction = true;
          const retryDelayMs =
            STREAM_RETRY_BASE_DELAY_MS * pass.terminatedRetryCount;
          sendTelemetryEvent("local_agent:terminated_stream_retry", {
            chatId: req.chatId,
            charehRequestId,
            retryCount: pass.terminatedRetryCount,
            error: String(err),
            phase: "response_finalization",
          });
          logger.warn(
            `Transient stream termination while finalizing response for chat ${req.chatId}; retrying pass (${pass.terminatedRetryCount}/${MAX_TERMINATED_STREAM_RETRIES}) after ${retryDelayMs}ms`,
          );
          await delay(retryDelayMs);
          continue;
        }
        if (isTerminatedStreamError(err)) {
          sendTelemetryEvent(
            "local_agent:terminated_stream_retries_exhausted",
            {
              chatId: req.chatId,
              charehRequestId,
              retryCount: pass.terminatedRetryCount,
              error: String(err),
              phase: "response_finalization",
            },
          );
        }
        logger.warn("Failed to retrieve stream response messages:", err);
        pass.steps = [];
        pass.responseMessages = [];
      }

      break;
    } finally {
      cleanupAttemptToolStreamingEntries();
    }
  }
  return pass;
}
