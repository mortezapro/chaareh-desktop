import { dispatchChatStream } from "./dispatch";
import { prepareStreamSelection } from "./selection";
import { prepareStreamUserPrompt } from "./user_prompt";
import { acceptPreparedStreamTurn } from "./acceptance";
import { createStreamPlaceholder } from "./placeholder";

import { completeStreamResponse } from "./completion";
import { loadStreamChat } from "./request_db";
import { createChatStreamRequestState } from "./request_state";

import { type IpcMainInvokeEvent } from "electron";

import { ChatStreamParamsSchema } from "@/ipc/types/chat";

import type { ChatStreamParams } from "@/ipc/types";

import type {
  ChatStreamErrorPayload,
  ChatStreamStartPayload,
  ChatStreamTransportEndPayload,
} from "@/chat_stream/protocol";
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";

import {
  streamTestResponse,
  getTestResponse,
} from "@/ipc/handlers/testing_chat_handlers";

import log from "electron-log";
import { sendTelemetryEvent } from "@/ipc/utils/telemetry";

import { userInputRegistry } from "@/user_input/main";

import { safeSend } from "@/ipc/utils/safe_sender";
import { releaseChatProducerInterest } from "@/window_infrastructure/main/production_high_volume";
import { queryInvalidationBus } from "@/window_infrastructure/main/query_invalidation_bus";

import { getCodexSubscriptionUserFacingError } from "@/ipc/services/codex_subscription/codex_subscription_errors";

import {
  releaseFreeAgentQuotaSlot,
  unmarkMessageAsUsingFreeAgentQuota,
} from "@/ipc/handlers/free_agent_quota_handlers";

import { setSentinelActiveChat } from "@/main/settings";

import {
  activeStreams,
  admittedStreams,
  admissionPendingStreams,
  streamCompletions,
  addTrackedValue,
  removeTrackedValue,
  markStreamAdmitted,
  partialResponses,
} from "./tracking";
import {
  streamAdmissionBlockCounts,
  chatStreamAdmissionBlockCounts,
  streamAdmissionWaiters,
  chatStreamAdmissionWaiters,
  waitForAdmissionBlockToClear,
} from "./admission";

const logger = log.scope("chat_stream_handlers");
export async function handleChatStreamRequest(
  event: IpcMainInvokeEvent,
  req: ChatStreamParams,
): Promise<number | "error" | undefined> {
  const state = createChatStreamRequestState();
  state.attachmentPaths = [];
  const abortController = new AbortController();

  // Set on every successful terminal path — including the agent-mode branches
  // that return early below. The `finally` block only arms a user-input
  // follow-up (`streamFinished`) when this is true, so leaving it false on a
  // turn that actually completed sweeps the armed request instead.
  state.finishedNaturally = false;
  state.replayedAcceptedFollowUp = false;
  state.mutatedPersistedChat = false;
  state.freeAgentQuotaReservationId = null;
  state.reservedFreeAgentQuotaMessageId = null;
  // Error handling also runs before model resolution succeeds. Keep only
  // the request's provider here; the authoritative model stays turn-local.

  // Expose a promise that resolves once this handler fully unwinds (see the
  // `finally` block) so `cancelStream` can await in-flight tool/file writes.
  let resolveCompletion: () => void = () => {};
  const completion = new Promise<void>((resolve) => {
    resolveCompletion = resolve;
  });
  addTrackedValue(streamCompletions, req.chatId, completion);
  try {
    // This legacy stream handler predates createTypedHandler, so enforce the
    // contract explicitly before any attachment string is decoded.
    const parsedRequest = ChatStreamParamsSchema.safeParse(req);
    if (!parsedRequest.success) {
      throw new charehError(
        parsedRequest.error.issues[0]?.message ?? "Invalid chat request.",
        charehErrorKind.Validation,
      );
    }
    req = parsedRequest.data;

    state.trackedStream = {
      abortController,
      sender: event.sender,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
    };
    addTrackedValue(activeStreams, req.chatId, state.trackedStream);
    admissionPendingStreams.add(abortController);

    const loadChatForStream = () => loadStreamChat(req.chatId);

    // Get the chat to check for existing messages
    let chat = await loadChatForStream();

    // Cancellation can arrive while the initial chat lookup is pending. Let
    // cancelTrackedStreams remain the sole sender of the cancelled end events
    // instead of also surfacing an admission/not-found error for this request.
    if (abortController.signal.aborted) {
      return req.chatId;
    }

    if (!chat) {
      throw new charehError(
        `Chat not found: ${req.chatId}`,
        charehErrorKind.NotFound,
      );
    }

    // PROTOCOL-GROUNDED REGION: admission barrier loop and atomic admission.
    // Keep in sync with src/chat_stream/host_transition.ts.
    while (true) {
      if ((chatStreamAdmissionBlockCounts.get(req.chatId) ?? 0) > 0) {
        const admitted = await waitForAdmissionBlockToClear({
          blockCounts: chatStreamAdmissionBlockCounts,
          waiters: chatStreamAdmissionWaiters,
          key: req.chatId,
          signal: abortController.signal,
        });
        if (!admitted) {
          return req.chatId;
        }
        chat = await loadChatForStream();
      }

      if (abortController.signal.aborted) {
        return req.chatId;
      }

      if (!chat) {
        throw new charehError(
          `Chat not found: ${req.chatId}`,
          charehErrorKind.NotFound,
        );
      }

      if ((streamAdmissionBlockCounts.get(chat.appId) ?? 0) > 0) {
        const admitted = await waitForAdmissionBlockToClear({
          blockCounts: streamAdmissionBlockCounts,
          waiters: streamAdmissionWaiters,
          key: chat.appId,
          signal: abortController.signal,
        });
        if (!admitted) {
          return req.chatId;
        }
        chat = await loadChatForStream();
        continue;
      }

      // Both admission blocks are clear. Remove the pending marker HERE, in
      // the same synchronous frame as the block checks above and before any
      // further `await`, so admission is atomic with barrier installation.
      // `cancelActiveStreamsForApp` deliberately skips controllers still in
      // `admissionPendingStreams`; a restore that installs its app barrier
      // (`blockNewStreamsForApp`) after this stream last checked the block but
      // before the marker is cleared would therefore neither cancel this
      // stream nor make it re-observe the new barrier, letting it start
      // mid-restore and dirty the freshly reverted tree after the revert
      // releases the app lock. Keeping the check-then-clear free of any
      // intervening `await` closes that window: the stream either observes the
      // barrier above and waits, or clears its marker before the barrier is
      // installed and is then a plain in-flight stream the restore cancels.
      // Do NOT introduce an `await` between the checks above and this line.
      admissionPendingStreams.delete(abortController);
      const concurrentChatCount = markStreamAdmitted(
        admittedStreams,
        req.chatId,
        state.trackedStream,
      );
      if (concurrentChatCount !== null) {
        sendTelemetryEvent("chat:concurrent-stream-started", {
          concurrentChatCount,
        });
      }
      break;
    }

    // Notify the renderer only after admission succeeds. Requests that arrive
    // during an in-progress restore wait above and then start normally,
    // keeping the submitted prompt owned by the stream instead of dropping it.
    safeSend(event.sender, "chat:stream:start", {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
    } satisfies ChatStreamStartPayload);

    // Record the streaming chat in the crash sentinel so a later force-close
    // can offer to upload it. We intentionally don't clear this when the
    // stream ends: the chat of the most recent stream stays the most likely
    // crash culprit even afterwards (its output stays mounted, and the
    // apply/build/preview steps run after the stream), so it remains the best
    // guess until the next stream replaces it. The latest stream wins, and the
    // value is cleared on clean exit.
    setSentinelActiveChat(req.chatId);

    const preparedSelection = await prepareStreamSelection({
      state,
      chat,
      req,
      event,
    });
    if (!preparedSelection) return req.chatId;
    const { selection, mode, baseSettings, isAcceptedReplay } =
      preparedSelection;
    const {
      storedAttachments,
      userPrompt,
      displayUserPrompt,
      implementPlanDisplayPrompt,
      selectedSourceComponents,
      defaultAiUserPrompt,
    } = await prepareStreamUserPrompt({ chat, req, state });
    const acceptedTurn = await acceptPreparedStreamTurn({
      req,
      state,
      selection,
      baseSettings,
      mode,
      isAcceptedReplay,
      event,
      implementPlanDisplayPrompt,
      displayUserPrompt,
      defaultAiUserPrompt,
    });
    if (!acceptedTurn) return req.chatId;
    const {
      userMessageId,
      settings,
      freeModelMode,
      attachmentDeliveryConfig,
      localAgentAiUserPrompt,
      willUseLocalAgentStream,
      placeholderAssistantMessage,
      updatedChat,
    } = await createStreamPlaceholder({
      acceptedTurn,
      req,
      event,
      mode,
      state,
      storedAttachments,
      selection,
      userPrompt,
      chat,
    });
    state.fullResponse = "";

    // Check if this is a test prompt
    const testResponse = getTestResponse(req.prompt);

    if (testResponse) {
      // For test prompts, use the dedicated function
      state.fullResponse = await streamTestResponse(
        event,
        req.chatId,
        req.invocationRef,
        req.streamId,
        testResponse,
        abortController,
        placeholderAssistantMessage.id,
      );
    } else {
      const dispatched = await dispatchChatStream({
        selection,
        settings,
        mode,
        updatedChat,
        selectedSourceComponents,
        willUseLocalAgentStream,
        req,
        attachmentDeliveryConfig,
        localAgentAiUserPrompt,
        defaultAiUserPrompt,
        implementPlanDisplayPrompt,
        displayUserPrompt,
        freeModelMode,
        state,
        userMessageId,
        placeholderAssistantMessage,
        event,
        abortController,
        storedAttachments,
      });
      if (dispatched.handled) return dispatched.value;
    }

    await completeStreamResponse({
      abortController,
      placeholderAssistantMessage,
      req,
      state,
      mode,
      userPrompt,
      event,
    });
    // Return the chat ID for backwards compatibility
    state.finishedNaturally = true;
    return req.chatId;
  } catch (error) {
    logger.error("Error calling LLM:", error);
    const isCodexSubscriptionModel =
      state.errorModelProvider === "codex-subscription";
    const errorMessage = isCodexSubscriptionModel
      ? getCodexSubscriptionUserFacingError(error)
      : ischarehError(error)
        ? error.message
        : String(error);
    const rendererError = isCodexSubscriptionModel
      ? errorMessage
      : `Sorry, there was an error processing your request: ${errorMessage}`;
    safeSend(event.sender, "chat:response:error", {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      error: rendererError,
    } satisfies ChatStreamErrorPayload);

    return "error";
  } finally {
    if (state.freeAgentQuotaReservationId !== null) {
      try {
        await releaseFreeAgentQuotaSlot(state.freeAgentQuotaReservationId);
      } catch (error) {
        logger.error("Failed to release pending Basic Agent quota", error);
      }
    }
    if (state.reservedFreeAgentQuotaMessageId !== null) {
      try {
        await unmarkMessageAsUsingFreeAgentQuota(
          state.reservedFreeAgentQuotaMessageId,
        );
      } catch (error) {
        logger.error("Failed to refund reserved Basic Agent quota", error);
      }
    }
    if (state.mutatedPersistedChat) {
      queryInvalidationBus.publish(
        [{ family: "chats" }, { family: "chat", chatId: req.chatId }],
        {
          originEndpoint: event.sender,
          // Every terminal path refreshes the origin's list; detail must
          // still be invalidated on errors/cancellation.
          originHandledScopes: [{ family: "chats" }],
        },
      );
    }
    releaseChatProducerInterest(event.sender, req.chatId);
    // Clean up the abort controller
    if (state.trackedStream) {
      removeTrackedValue(activeStreams, req.chatId, state.trackedStream);
      removeTrackedValue(admittedStreams, req.chatId, state.trackedStream);
    }
    admissionPendingStreams.delete(abortController);
    partialResponses.delete(abortController);

    // Notify renderer that stream has ended. When the stream was cancelled,
    // `cancelTrackedStreams` is the sole sender of the end events (it emits
    // both `chat:response:end` with `wasCancelled` and `chat:stream:end`
    // as soon as it aborts this stream). Sending `chat:stream:end` here too
    // would deliver a duplicate end event to the renderer, so skip it on the
    // aborted path.
    if (!abortController.signal.aborted) {
      safeSend(event.sender, "chat:stream:end", {
        chatId: req.chatId,
      } satisfies ChatStreamTransportEndPayload);
    }
    if (!state.replayedAcceptedFollowUp) {
      if (state.finishedNaturally) {
        userInputRegistry.streamFinished(req.chatId);
      } else if (!activeStreams.has(req.chatId)) {
        // Errors and cancellation sweep pending user inputs; only successful
        // natural completion can arm a follow-up dispatch.
        // A memory-owned follow-up stays due on dispatch failure. Sweeping
        // it here would prevent renderer focus/remount from retrying it.
        userInputRegistry.sweepChat(req.chatId, req.userInputRequestId);
      }
    }

    // Signal any awaiting `cancelStream` call that all writes have settled,
    // then drop the (now-resolved) completion promise for this chat. Resolve
    // before deleting so a reader that consults the map after the abort still
    // observes a settled promise rather than a missing entry.
    resolveCompletion();
    removeTrackedValue(streamCompletions, req.chatId, completion);
  }
}
