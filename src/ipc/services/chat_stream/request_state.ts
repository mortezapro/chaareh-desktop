import type { TrackedStream } from "./tracking";

/** Per invocation: terminal paths and delegated providers share live state. */
export interface ChatStreamRequestState {
  attachmentPaths: string[];
  trackedStream: TrackedStream | undefined;
  finishedNaturally: boolean;
  replayedAcceptedFollowUp: boolean;
  mutatedPersistedChat: boolean;
  freeAgentQuotaReservationId: number | null;
  reservedFreeAgentQuotaMessageId: number | null;
  errorModelProvider: string | undefined;
  charehRequestId: string | undefined;
  isBasicAgentModeRequest: boolean;
  fullResponse: string;
  maxTokensUsed: number | undefined;
}

export function createChatStreamRequestState(): ChatStreamRequestState {
  return {
    attachmentPaths: [],
    trackedStream: undefined,
    finishedNaturally: false,
    replayedAcceptedFollowUp: false,
    mutatedPersistedChat: false,
    freeAgentQuotaReservationId: null,
    reservedFreeAgentQuotaMessageId: null,
    errorModelProvider: undefined,
    charehRequestId: undefined,
    isBasicAgentModeRequest: false,
    fullResponse: "",
    maxTokensUsed: undefined,
  };
}
