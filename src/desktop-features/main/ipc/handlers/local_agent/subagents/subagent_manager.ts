/** Public sub-agent API. Internal modules depend on their owners, never this facade. */
export { SUBAGENT_NONTERMINAL_STATUSES } from "./state";

export {
  prepareImplementerRunContext,
  syncRootImplementerProviderContext,
} from "./subagent_models";

export {
  buildRemediationPrompt,
  isAcceptableImplementerJoinStatus,
  buildExplorerFollowupAssignment,
  prepareSubagentStepMessages,
  buildBoundedModelHistory,
  buildSubagentAssignment,
  shouldDrainMutationOnAbort,
  resolveSubagentSystemPrompt,
  isReusableReviewStatus,
  buildReboundReviewState,
  isWaitCompleteStatus,
  isTerminalSubagentStatus,
  isSubagentJoinReady,
  reviewFollowupAvailability,
  buildAllExcludedReviewResult,
} from "./subagent_policy";

export {
  recoverInterruptedSubagents,
  listSubagents,
  getSubagentMessages,
  getSubagentActivities,
  updateSubagentActivity,
} from "./subagent_store";

export { runAutoReviewBarrier } from "./subagent_auto_review";

export {
  withFinalizationAdmission,
  waitForSubagents,
  waitForOwnedSubagentsAndSealTurn,
} from "./subagent_join";

export { raceWithAbort, waitForAbortableDelay } from "./subagent_abort";

export { setSubagentEventTarget, emitSubagentUpdate } from "./subagent_events";

export {
  settleSubagentsForChatDeletion,
  blockSubagentAdmissionsForChat,
  settleAllSubagentsForReset,
} from "./subagent_disposal";

export { spawnModelSubagent, cancelSubagent } from "./subagent_spawn";

export {
  startReview,
  skipReviewAutoFix,
  buildFixFindingsPrompt,
} from "./subagent_review";

export { sendSubagentMessage, followupSubagent } from "./subagent_followup";

export { assertSubagentFollowupAllowed } from "./subagent_permissions";
