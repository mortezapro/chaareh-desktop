import { db } from "@/db";
import { messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import type { ChatStreamErrorPayload } from "@/chat_stream/protocol";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

import {
  normalizeModelSelection,
  resolveDefaultModelSelection,
} from "@/ipc/utils/model_effort";

import { safeSend } from "@/ipc/utils/safe_sender";

import { parseMediaMentions } from "@/shared/parse_media_mentions";

import { isBasicAgentMode } from "@/lib/schemas";

import {
  assertChatModeCompatibleWithModel,
  resolveChatModeForTurn,
} from "@/ipc/handlers/chat_mode_resolution";

import { isChatTurnAlreadyAccepted } from "@/ipc/handlers/chat_turn_acceptance";

import { reserveFreeAgentQuotaSlot } from "@/ipc/handlers/free_agent_quota_handlers";

import { readSettings } from "@/main/settings";

import { inspectBase64DataUrl } from "@/shared/chatAttachmentLimits";

import {
  MANAGED_PROVIDER_ID,
  unsupportedManagedAttachments,
  MANAGED_ATTACHMENT_MESSAGE,
} from "@/shared/managed_attachment_capabilities";

import type { ChatStreamBindings } from "./bindings";

export async function prepareStreamSelection(
  bindings: Pick<ChatStreamBindings, "state" | "chat" | "req" | "event">,
) {
  const { state, chat, req, event } = bindings;
  const baseSettings = readSettings();
  state.errorModelProvider =
    chat.modelSelection?.provider ?? baseSettings.selectedModel.provider;
  const selection = {
    selectedModel: chat.modelSelection
      ? await normalizeModelSelection(chat.modelSelection)
      : await resolveDefaultModelSelection(baseSettings),
  };
  state.errorModelProvider = selection.selectedModel.provider;
  const mode = await resolveChatModeForTurn({
    storedChatMode: chat.chatMode,
    requestedChatMode: req.requestedChatMode,
    settings: { ...baseSettings, selectedModel: selection.selectedModel },
  });
  assertChatModeCompatibleWithModel(mode.settings, mode.mode);
  // Reject capability mismatches before quota, redo, attachment writes,
  // durable acceptance, or clearing the user's composer.
  if (selection.selectedModel.provider === MANAGED_PROVIDER_ID) {
    const unsupported = unsupportedManagedAttachments(
      (req.attachments ?? []).map((file) => ({
        name: file.name,
        type: file.type,
        attachmentType: file.attachmentType,
      })),
    );
    if (unsupported.length || parseMediaMentions(req.prompt).length) {
      throw new charehError(
        MANAGED_ATTACHMENT_MESSAGE +
          (unsupported.length ? ` Files: ${unsupported.join(", ")}` : ""),
        charehErrorKind.Validation,
      );
    }
    for (const attachment of req.attachments ?? []) {
      if (attachment.attachmentType !== "chat-context") continue;
      const inspection = inspectBase64DataUrl(attachment.data);
      if (!inspection.ok) continue; // Existing wire validation reports it.
      const sample = Buffer.from(
        attachment.data.slice(inspection.payloadStart),
        "base64",
      ).subarray(0, 8192);
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(sample, {
          stream: true,
        });
        if (sample.includes(0) || sample.subarray(0, 5).toString() === "%PDF-")
          throw new Error("binary");
      } catch {
        throw new charehError(
          `"${attachment.name}" is not a supported UTF-8 text file. ${MANAGED_ATTACHMENT_MESSAGE}`,
          charehErrorKind.Validation,
        );
      }
    }
  }

  // Reserve quota before redo or attachment persistence. The reservation
  // is converted to a durable message mark only after turn acceptance.
  state.isBasicAgentModeRequest = isBasicAgentMode({
    ...mode.settings,
    selectedChatMode: mode.mode,
  });
  const isAcceptedReplay = isChatTurnAlreadyAccepted(db, {
    chatId: req.chatId,
    chatTurnIntentId: req.intentId,
    userInputRequestId: req.userInputRequestId,
  });
  if (state.isBasicAgentModeRequest && !isAcceptedReplay) {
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
  }

  // Handle redo option: remove the most recent messages if needed
  if (req.redo) {
    // Get the most recent messages
    const chatMessages = [...chat.messages];

    // Find the most recent user message
    let lastUserMessageIndex = chatMessages.length - 1;
    while (
      lastUserMessageIndex >= 0 &&
      chatMessages[lastUserMessageIndex].role !== "user"
    ) {
      lastUserMessageIndex--;
    }

    if (lastUserMessageIndex >= 0) {
      // Delete the user message
      await db
        .delete(messages)
        .where(eq(messages.id, chatMessages[lastUserMessageIndex].id));
      state.mutatedPersistedChat = true;

      // If there's an assistant message after the user message, delete it too
      if (
        lastUserMessageIndex < chatMessages.length - 1 &&
        chatMessages[lastUserMessageIndex + 1].role === "assistant"
      ) {
        await db
          .delete(messages)
          .where(eq(messages.id, chatMessages[lastUserMessageIndex + 1].id));
      }
    }
  }

  return { selection, mode, baseSettings, isAcceptedReplay };
}
