import { db } from "@/db";
import { chats } from "@/db/schema";

import { eq } from "drizzle-orm";

import type {
  ChatStreamChunkPayload,
  ChatStreamEndPayload,
  ChatStreamErrorPayload,
} from "@/chat_stream/protocol";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

import { normalizeModelSelection } from "@/ipc/utils/model_effort";

import { safeSend } from "@/ipc/utils/safe_sender";
import { sendChatChunk } from "@/window_infrastructure/main/production_high_volume";

import { isBasicAgentMode } from "@/lib/schemas";

import {
  assertChatModeCompatibleWithModel,
  normalizeStoredChatMode,
  resolveChatModeForTurn,
} from "@/ipc/handlers/chat_mode_resolution";

import { acceptChatTurn } from "@/ipc/handlers/chat_turn_acceptance";
import { withChatQueueLock } from "@/chat_stream/queue_lock";
import {
  commitFreeAgentQuotaSlot,
  releaseFreeAgentQuotaSlot,
  reserveFreeAgentQuotaSlot,
} from "@/ipc/handlers/free_agent_quota_handlers";

import { executionObserver } from "./actor_bridge";

import type { ChatStreamBindings, AcceptedStreamTurn } from "./bindings";

export async function acceptPreparedStreamTurn(
  bindings: Pick<
    ChatStreamBindings,
    | "req"
    | "state"
    | "selection"
    | "baseSettings"
    | "mode"
    | "isAcceptedReplay"
    | "event"
    | "implementPlanDisplayPrompt"
    | "displayUserPrompt"
    | "defaultAiUserPrompt"
  >,
): Promise<AcceptedStreamTurn | null> {
  const {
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
  } = bindings;
  const acceptTurn = () =>
    withChatQueueLock(req.chatId, async () => {
      const latestChat = db
        .select({
          chatMode: chats.chatMode,
          modelSelection: chats.modelSelection,
        })
        .from(chats)
        .where(eq(chats.id, req.chatId))
        .get();
      if (!latestChat) {
        throw new charehError(
          `Chat not found: ${req.chatId}`,
          charehErrorKind.NotFound,
        );
      }

      state.errorModelProvider =
        latestChat.modelSelection?.provider ?? selection.selectedModel.provider;
      selection.selectedModel = latestChat.modelSelection
        ? await normalizeModelSelection(latestChat.modelSelection)
        : selection.selectedModel;
      state.errorModelProvider = selection.selectedModel.provider;
      const latestResolution = await resolveChatModeForTurn({
        storedChatMode: latestChat.chatMode,
        requestedChatMode:
          req.requestedChatMode ?? normalizeStoredChatMode(latestChat.chatMode),
        settings: { ...baseSettings, selectedModel: selection.selectedModel },
      });
      ({ settings: mode.settings, mode: mode.mode } = latestResolution);
      assertChatModeCompatibleWithModel(mode.settings, mode.mode);
      state.isBasicAgentModeRequest = isBasicAgentMode({
        ...mode.settings,
        selectedChatMode: mode.mode,
      });

      if (
        state.isBasicAgentModeRequest &&
        state.freeAgentQuotaReservationId === null &&
        !isAcceptedReplay
      ) {
        const quotaReservation = await reserveFreeAgentQuotaSlot();
        if (quotaReservation.kind === "quota-exceeded") {
          const { quotaStatus } = quotaReservation;
          safeSend(event.sender, "chat:response:error", {
            chatId: req.chatId,
            invocationRef: req.invocationRef,
            streamId: req.streamId,
            error: JSON.stringify({
              type: "FREE_AGENT_QUOTA_EXCEEDED",
              hoursUntilReset: quotaStatus.hoursUntilReset,
              resetTime: quotaStatus.resetTime,
            }),
          } satisfies ChatStreamErrorPayload);
          return null;
        }
        state.freeAgentQuotaReservationId = quotaReservation.reservationId;
      } else if (
        !state.isBasicAgentModeRequest &&
        state.freeAgentQuotaReservationId !== null
      ) {
        await releaseFreeAgentQuotaSlot(state.freeAgentQuotaReservationId);
        state.freeAgentQuotaReservationId = null;
      }

      const persistAcceptedTurn = () =>
        acceptChatTurn(db, {
          chatId: req.chatId,
          storedChatMode: latestChat.chatMode,
          selectedChatMode: mode.mode,
          selectedModel: selection.selectedModel,
          content:
            implementPlanDisplayPrompt ??
            displayUserPrompt ??
            defaultAiUserPrompt,
          userInputRequestId: req.userInputRequestId,
          chatTurnIntentId: req.intentId,
          chatTurnIntent: executionObserver(req)?.intent,
          usingFreeAgentModeQuota: state.freeAgentQuotaReservationId !== null,
        });
      if (state.freeAgentQuotaReservationId === null) {
        return persistAcceptedTurn();
      }

      const reservationId = state.freeAgentQuotaReservationId;
      const acceptedTurn = await commitFreeAgentQuotaSlot(
        reservationId,
        persistAcceptedTurn,
      );
      state.freeAgentQuotaReservationId = null;
      if (acceptedTurn.userMessageId !== null) {
        state.reservedFreeAgentQuotaMessageId = acceptedTurn.userMessageId;
      }
      return acceptedTurn;
    });

  const acceptedTurn = await acceptTurn();
  if (acceptedTurn === null) {
    return null;
  }
  state.mutatedPersistedChat = true;

  // Accept the user message and latch an implicit chat's first mode in one
  // synchronous transaction. This keeps the idempotent message insert and
  // the mode latch atomic. The conditional update also arbitrates
  // concurrent first turns; a loser reloads and uses the winner below.
  state.mutatedPersistedChat = true;
  if (acceptedTurn.userMessageId !== null) {
    executionObserver(req)?.onAccepted?.(acceptedTurn.userMessageId);
  }

  if (acceptedTurn.userMessageId === null) {
    // A renderer replayed a continuation after main had already accepted
    // the same idempotency key. Confirm acceptance without
    // inserting another user message or starting another model turn. The
    // transaction above also repairs a still-null first-turn mode.
    state.replayedAcceptedFollowUp = true;
    sendChatChunk(event.sender, {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      acceptedUserInputRequestId: req.userInputRequestId,
    } satisfies ChatStreamChunkPayload);
    const terminalResponse = {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      updatedFiles: false,
    } satisfies ChatStreamEndPayload;
    safeSend(event.sender, "chat:response:end", terminalResponse);
    return null;
  }

  if (acceptedTurn.authoritativeModel) {
    state.errorModelProvider = acceptedTurn.authoritativeModel.provider;
    selection.selectedModel = await normalizeModelSelection(
      acceptedTurn.authoritativeModel,
    );
    state.errorModelProvider = selection.selectedModel.provider;
    mode.settings = {
      ...mode.settings,
      selectedModel: selection.selectedModel,
    };
  }

  const authoritativeResolution = await resolveChatModeForTurn({
    storedChatMode: acceptedTurn.authoritativeChatMode,
    requestedChatMode:
      req.requestedChatMode ??
      normalizeStoredChatMode(acceptedTurn.authoritativeChatMode),
    settings: mode.settings,
  });
  ({ settings: mode.settings, mode: mode.mode } = authoritativeResolution);
  assertChatModeCompatibleWithModel(mode.settings, mode.mode);

  return acceptedTurn as AcceptedStreamTurn;
}
