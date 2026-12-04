import { v4 as uuidv4 } from "uuid";

import { db } from "@/db";
import { chats, messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import { getcharehAppPath } from "@/paths/paths";

import type { ChatStreamChunkPayload } from "@/chat_stream/protocol";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

import { sendChatChunk } from "@/window_infrastructure/main/production_high_volume";

import { isBasicAgentMode, isLocalAgentBackedMode } from "@/lib/schemas";
import { isFreeProModel } from "@/lib/freeProModel";

import { unmarkMessageAsUsingFreeAgentQuota } from "@/ipc/handlers/free_agent_quota_handlers";

import { getCurrentCommitHash } from "@/ipc/utils/git_utils";

import {
  buildLocalAgentAttachmentInfo,
  resolveAttachmentDeliveryConfig,
} from "@/ipc/utils/chat_attachment_utils";

import { toRendererMessage } from "@/ipc/utils/renderer_chat_message";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_attachment_capabilities";

import type { ChatStreamBindings } from "./bindings";

export async function createStreamPlaceholder(
  bindings: Pick<
    ChatStreamBindings,
    | "acceptedTurn"
    | "req"
    | "event"
    | "mode"
    | "state"
    | "storedAttachments"
    | "selection"
    | "userPrompt"
    | "chat"
  >,
) {
  const {
    acceptedTurn,
    req,
    event,
    mode,
    state,
    storedAttachments,
    selection,
    userPrompt,
    chat,
  } = bindings;
  const userMessageId = acceptedTurn.userMessageId;
  if (req.userInputRequestId) {
    sendChatChunk(event.sender, {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      acceptedUserInputRequestId: req.userInputRequestId,
    } satisfies ChatStreamChunkPayload);
  }
  const settings = {
    ...mode.settings,
    selectedChatMode: mode.mode,
  };
  state.isBasicAgentModeRequest = isBasicAgentMode(settings);
  if (
    !state.isBasicAgentModeRequest &&
    state.reservedFreeAgentQuotaMessageId !== null
  ) {
    await unmarkMessageAsUsingFreeAgentQuota(
      state.reservedFreeAgentQuotaMessageId,
    );
    state.reservedFreeAgentQuotaMessageId = null;
  }
  const freeModelMode = isFreeProModel(settings.selectedModel);
  const hasImageAttachments = storedAttachments.some((attachment) =>
    attachment.mimeType.startsWith("image/"),
  );
  const hasUploadedAttachments = storedAttachments.some(
    (attachment) => attachment.attachmentType === "upload-to-codebase",
  );
  const attachmentDeliveryConfig = resolveAttachmentDeliveryConfig({
    mode: mode.mode,
    settings,
    hasImageAttachments,
    hasUploadedAttachments,
  });
  if (selection.selectedModel.provider === MANAGED_PROVIDER_ID) {
    attachmentDeliveryConfig.includeImageParts = false;
    attachmentDeliveryConfig.addSystemVisionInstructions = false;
  }
  const localAgentAiUserPrompt =
    userPrompt +
    buildLocalAgentAttachmentInfo(storedAttachments, attachmentDeliveryConfig);
  sendChatChunk(event.sender, {
    chatId: req.chatId,
    invocationRef: req.invocationRef,
    streamId: req.streamId,
    effectiveChatMode: mode.mode,
  } satisfies ChatStreamChunkPayload);
  // Only چاره Pro requests have request ids.
  if (settings.enablecharehPro) {
    // Generate requestId early so it can be saved with the message
    state.charehRequestId = uuidv4();
  }
  const willUseLocalAgentStream = isLocalAgentBackedMode(mode.mode);
  if (!willUseLocalAgentStream) {
    throw new charehError(
      `Chat mode ${mode.mode} is not backed by the local agent stream`,
      charehErrorKind.Internal,
    );
  }

  // Add a placeholder assistant message immediately
  const [placeholderAssistantMessage] = await db
    .insert(messages)
    .values({
      chatId: req.chatId,
      role: "assistant",
      content: "", // Start with empty content
      // Agentic tools apply their mutations as they run. Mark their
      // messages as already handled so legacy proposal actions cannot
      // replay tool XML after an error or cancellation.
      approvalState: willUseLocalAgentStream ? "approved" : null,
      requestId: state.charehRequestId,
      model: settings.selectedModel.name,
      sourceCommitHash: await getCurrentCommitHash({
        path: getcharehAppPath(chat.app.path),
      }),
    })
    .returning();

  // Fetch updated chat data after possible deletions and additions
  const updatedChat = await db.query.chats.findFirst({
    where: eq(chats.id, req.chatId),
    with: {
      messages: {
        orderBy: (messages, { asc }) => [
          asc(messages.createdAt),
          asc(messages.id),
        ],
      },
      app: true, // Include app information
    },
  });

  if (!updatedChat) {
    throw new charehError(
      `Chat not found: ${req.chatId}`,
      charehErrorKind.NotFound,
    );
  }

  // Send the messages right away so that the loading state is shown for the message.
  sendChatChunk(event.sender, {
    chatId: req.chatId,
    invocationRef: req.invocationRef,
    streamId: req.streamId,
    messages: updatedChat.messages.map(toRendererMessage),
  } satisfies ChatStreamChunkPayload);

  return {
    userMessageId,
    settings,
    freeModelMode,
    attachmentDeliveryConfig,
    localAgentAiUserPrompt,
    willUseLocalAgentStream,
    placeholderAssistantMessage,
    updatedChat,
  };
}
