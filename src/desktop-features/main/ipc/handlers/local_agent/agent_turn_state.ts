import type { ModelMessage } from "ai";
import type { Todo } from "./tools/types";
import type { RetryReplayEvent } from "./retry_replay_utils";
import type { MutationActivityOwner } from "./subagents/mutation_activity_tracker";

/** Mutable data shared by this turn's callbacks, retries, and terminal paths. */
export function createLocalAgentTurnState() {
  return {
    fullResponse: "",
    streamingPreview: "",
    streamingPreviewToolCallId: null as string | null,
    activeRetryReplayEvents: null as RetryReplayEvent[] | null,
    postCompactionContentStart: null as number | null,
    savedFinalAiMessages: false,
    lastCompletedStepHistory: [] as ModelMessage[],
    postMidTurnCompactionStartStep: null as number | null,
    persistedTodos: [] as Todo[],
    rootMutationOwner: undefined as MutationActivityOwner | undefined,
    loadedGuides: 0,
    invalidBatches: 0,
    compactBeforeNextStep: false,
    compactedMidTurn: false,
    compactionFailedMidTurn: false,
    todoFollowUpLoops: 0,
    hasInjectedPlanningQuestionnaireReflection: false,
    currentMessageHistory: [] as ModelMessage[],
    persistedTodoNotice: undefined as ModelMessage | undefined,
    usedAttachmentAccessTool: false,
    totalStepsExecuted: 0,
    hitStepLimit: false,
    modelRefused: false,
    modelAttemptedBuild: false,
  };
}

/** A follow-up starts a new pass; retries retain its text and step accounting. */
export function createLocalAgentPassState() {
  return {
    passProducedChatText: false,
    responseMessages: [] as ModelMessage[],
    steps: [] as Array<{
      toolCalls: Array<unknown>;
      response?: { messages?: ModelMessage[] };
    }>,
    terminatedRetryCount: 0,
    needsContinuationInstruction: false,
    injectionBaseMessageCount: 0,
  };
}

/** SDK callback and iteration failures must remain local to one attempt. */
export function createLocalAgentAttemptState() {
  return {
    streamErrorFromCallback: undefined as unknown,
    compactedBaseMessages: undefined as ModelMessage[] | undefined,
    inThinkingBlock: false,
    streamErrorFromIteration: undefined as unknown,
  };
}

export type LocalAgentTurnState = ReturnType<typeof createLocalAgentTurnState>;
export type LocalAgentPassState = ReturnType<typeof createLocalAgentPassState>;
export type LocalAgentAttemptState = ReturnType<
  typeof createLocalAgentAttemptState
>;
