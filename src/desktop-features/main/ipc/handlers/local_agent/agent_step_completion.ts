import {
  getPlanningQuestionnaireErrorFromStep,
  buildPlanningQuestionnaireReflectionMessage,
} from "./agent_stream_policy";

import { getManagedBinding } from "@/ipc/services/managed_task_store";

import { ToolSet } from "ai";
import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import { estimateToolResultTokens } from "@/ipc/utils/token_utils";

import { getAiMessagesJsonIfWithinLimit } from "@/ipc/utils/ai_messages_utils";

import { checkAndMarkForCompaction } from "@/ipc/handlers/compaction/compaction_handler";

import type { StepResult } from "ai";
import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function finishAgentStep(
  step: StepResult<ToolSet>,
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "turn"
    | "evaluateContext"
    | "managedKey"
    | "charehRequestId"
    | "policy"
    | "contextStartedAt"
    | "accumulatedAiMessages"
    | "placeholderMessageId"
    | "pendingUserMessages"
    | "planModeOnly"
    | "req"
    | "settings"
  >,
) {
  const {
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
  } = bindings;

  turn.modelAttemptedBuild ||= step.toolCalls.some(
    ({ toolName }) => toolName === "run_build",
  );
  if (evaluateContext && managedKey) {
    const invalidCalls = step.toolCalls.filter(
      (call) => "invalid" in call && call.invalid === true,
    ).length;
    if (invalidCalls) turn.invalidBatches++;
    const binding = await getManagedBinding(managedKey).catch(() => undefined);
    logger.debug("Managed context step usage", {
      requestId: charehRequestId,
      runId: binding?.runId,
      policy,
      inputTokens: step.usage.inputTokens,
      cachedInputTokens: step.usage.inputTokenDetails?.cacheReadTokens,
      outputTokens: step.usage.outputTokens,
      reasoningTokens: step.usage.outputTokenDetails?.reasoningTokens,
      elapsedMs: Date.now() - contextStartedAt,
      invalidCalls,
      invalidBatches: turn.invalidBatches,
      loadedGuides: turn.loadedGuides,
    });
  }
  // The SDK final response may never resolve after cancellation.
  // Checkpoint completed tool exchanges independently of it.
  turn.lastCompletedStepHistory = [
    ...accumulatedAiMessages,
    ...(step.response?.messages ?? []),
  ];
  const checkpoint = getAiMessagesJsonIfWithinLimit(
    turn.lastCompletedStepHistory,
  );
  if (checkpoint)
    await db
      .update(messages)
      .set({ aiMessagesJson: checkpoint })
      .where(eq(messages.id, placeholderMessageId));
  if (!turn.hasInjectedPlanningQuestionnaireReflection) {
    const questionnaireError = getPlanningQuestionnaireErrorFromStep(step);
    if (questionnaireError) {
      pendingUserMessages.push([
        {
          type: "text",
          text: buildPlanningQuestionnaireReflectionMessage(
            questionnaireError,
            planModeOnly,
          ),
        },
      ]);
      turn.hasInjectedPlanningQuestionnaireReflection = true;
      logger.info(
        `Injected synthetic planning_questionnaire reflection message for chat ${req.chatId}`,
      );
    }
  }

  if (
    settings.enableContextCompaction === false ||
    turn.compactedMidTurn ||
    typeof step.usage.totalTokens !== "number"
  ) {
    return;
  }

  const toolErrors = (step.content ?? []).filter(
    (part) => part.type === "tool-error",
  );
  const toolResultTokens = estimateToolResultTokens(
    step.toolResults ?? [],
    toolErrors,
  );
  const projectedNextRequestTokens = step.usage.totalTokens + toolResultTokens;
  const shouldCompact = await checkAndMarkForCompaction(
    req.chatId,
    projectedNextRequestTokens,
  );

  if (toolResultTokens > 0) {
    logger.info(
      `Projected next request for chat ${req.chatId}: ${projectedNextRequestTokens} tokens (${step.usage.totalTokens} engine-reported + ${toolResultTokens} estimated tool-result tokens)`,
    );
  }

  // If this step triggered tool calls, compact before the next step
  // in this same user turn instead of waiting for the next message.
  // Only attempt mid-turn compaction once per turn.
  if (
    shouldCompact &&
    step.toolCalls.length > 0 &&
    !turn.compactionFailedMidTurn
  ) {
    turn.compactBeforeNextStep = true;
  }
}
