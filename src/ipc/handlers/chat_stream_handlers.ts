import { app } from "electron";
import log from "electron-log";
import { userInputRegistry } from "@/user_input/main";
import { createTypedHandler } from "./base";
import { chatContracts } from "../types/chat";
import { noteAck } from "./testing_chat_handlers";
import {
  pendingActorStreamCancellations,
  setChatStreamRequestHandler,
} from "@/ipc/services/chat_stream/actor_bridge";
import {
  activeStreams,
  admissionPendingStreams,
  streamCompletions,
  partialResponses,
} from "@/ipc/services/chat_stream/tracking";
import {
  streamAdmissionBlockCounts,
  chatStreamAdmissionBlockCounts,
  streamAdmissionWaiters,
  chatStreamAdmissionWaiters,
  resolveAllAdmissionWaiters,
} from "@/ipc/services/chat_stream/admission";
import { cancelTrackedStreams } from "@/ipc/services/chat_stream/cancellation";
import { handleChatStreamRequest } from "@/ipc/services/chat_stream/request";
const logger = log.scope("chat_stream_handlers");

export function registerChatStreamHandlers() {
  // Abort in-flight LLM streams on quit so the process can exit promptly and
  // the module-level stream-tracking maps don't outlive their renderer.
  // (Guarded: `app` is undefined when this module is imported in unit tests.)
  app?.on?.("before-quit", () => {
    userInputRegistry.dispose();
    for (const controllers of activeStreams.values()) {
      controllers.forEach(({ abortController }) => abortController.abort());
    }
    activeStreams.clear();
    partialResponses.clear();
    streamCompletions.clear();
    streamAdmissionBlockCounts.clear();
    chatStreamAdmissionBlockCounts.clear();
    admissionPendingStreams.clear();
    pendingActorStreamCancellations.clear();
    resolveAllAdmissionWaiters(streamAdmissionWaiters);
    resolveAllAdmissionWaiters(chatStreamAdmissionWaiters);
  });

  createTypedHandler(
    chatContracts.responseAck,
    async (_event, { chatId, lastSeq }) => {
      noteAck(chatId, lastSeq);
    },
  );
  setChatStreamRequestHandler(handleChatStreamRequest);

  // Handler to cancel an ongoing stream
  createTypedHandler(chatContracts.cancelStream, async (event, chatId) => {
    const cancelled = await cancelTrackedStreams([chatId], event.sender);
    if (!cancelled) {
      logger.warn(`No active stream found for chat ${chatId}`);
    }

    return true;
  });
}

export {
  type ChatStreamExecutionObserver,
  settleUnobservedChatStreamResult,
  createObservedChatStreamSender,
  registerLegacyChatStreamTestHandler,
  executeChatStreamFromActor,
  markPendingActorStreamCancellation,
  takePendingActorStreamCancellation,
  clearPendingActorStreamCancellation,
} from "@/ipc/services/chat_stream/actor_bridge";
export {
  getActiveStreamCount,
  addTrackedValue,
  removeTrackedValue,
  markStreamAdmitted,
  setPartialResponseForStream,
  takePartialResponseForStream,
} from "@/ipc/services/chat_stream/tracking";
export {
  blockNewStreamsForApp,
  blockNewStreamsForChat,
} from "@/ipc/services/chat_stream/admission";
export {
  cancelAllActiveStreams,
  cancelActiveStreamsForChat,
  cancelActiveStreamsForApp,
  hasActiveStreamsForApp,
} from "@/ipc/services/chat_stream/cancellation";
export { processStreamChunks } from "@/ipc/services/chat_stream/chunk_processor";
export {
  removeProblemReportTags,
  removecharehTags,
  hasUnclosedcharehWrite,
  formatMessagesForSummary,
} from "@/ipc/services/chat_stream/content";
export { resolveImplementerCapabilityState } from "@/ipc/services/chat_stream/implementer_context";
