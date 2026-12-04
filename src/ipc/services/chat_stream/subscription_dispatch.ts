import { db } from "@/db";
import { chats, messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import type { ChatStreamEndPayload } from "@/chat_stream/protocol";

import { safeSend } from "@/ipc/utils/safe_sender";

import { codexSubscriptionService } from "@/ipc/services/codex_subscription/codex_subscription_service";

import { claudeSubscriptionService } from "@/ipc/services/claude_subscription/claude_subscription_service";

import { getInlineImageMimeType } from "@/ipc/utils/chat_attachment_utils";

import type { ChatStreamBindings } from "./bindings";

export async function runSubscriptionStream(
  bindings: Pick<
    ChatStreamBindings,
    | "isCodexSubscription"
    | "updatedChat"
    | "defaultAiUserPrompt"
    | "state"
    | "appPath"
    | "selection"
    | "mode"
    | "abortController"
    | "processResponseChunkUpdate"
    | "req"
    | "placeholderAssistantMessage"
    | "event"
    | "isClaudeSubscription"
  >,
) {
  const {
    isCodexSubscription,
    updatedChat,
    defaultAiUserPrompt,
    state,
    appPath,
    selection,
    mode,
    abortController,
    processResponseChunkUpdate,
    req,
    placeholderAssistantMessage,
    event,
    isClaudeSubscription,
  } = bindings;
  if (isCodexSubscription) {
    const result = await codexSubscriptionService.runTurn({
      threadId: updatedChat.externalThreadId,
      prompt: defaultAiUserPrompt,
      imagePaths: state.attachmentPaths.filter((filePath) =>
        Boolean(getInlineImageMimeType(filePath)),
      ),
      cwd: appPath,
      model: selection.selectedModel.name,
      effortLevel: selection.selectedModel.effortLevel,
      readOnly: mode.mode === "ask",
      signal: abortController.signal,
      onDelta: async (delta) => {
        state.fullResponse += delta;
        state.fullResponse = await processResponseChunkUpdate({
          fullResponse: state.fullResponse,
        });
      },
    });
    state.fullResponse = result.content || state.fullResponse;
    await db
      .update(chats)
      .set({
        agentBackend: "codex-subscription",
        externalThreadId: result.threadId,
      })
      .where(eq(chats.id, req.chatId));
    await db
      .update(messages)
      .set({ content: state.fullResponse })
      .where(eq(messages.id, placeholderAssistantMessage.id));
    safeSend(event.sender, "chat:response:end", {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      updatedFiles: false,
    } satisfies ChatStreamEndPayload);
    state.finishedNaturally = true;
    return true;
  }

  if (isClaudeSubscription) {
    const result = await claudeSubscriptionService.runTurn({
      sessionId: updatedChat.externalThreadId,
      prompt: defaultAiUserPrompt,
      cwd: appPath,
      model: selection.selectedModel.name,
      effortLevel: selection.selectedModel.effortLevel,
      readOnly: mode.mode === "ask",
      signal: abortController.signal,
      onDelta: async (delta) => {
        state.fullResponse += delta;
        state.fullResponse = await processResponseChunkUpdate({
          fullResponse: state.fullResponse,
        });
      },
    });
    state.fullResponse = result.content || state.fullResponse;
    await db
      .update(chats)
      .set({
        agentBackend: "claude-subscription",
        externalThreadId: result.sessionId,
      })
      .where(eq(chats.id, req.chatId));
    await db
      .update(messages)
      .set({ content: state.fullResponse })
      .where(eq(messages.id, placeholderAssistantMessage.id));
    safeSend(event.sender, "chat:response:end", {
      chatId: req.chatId,
      invocationRef: req.invocationRef,
      streamId: req.streamId,
      updatedFiles: false,
    } satisfies ChatStreamEndPayload);
    state.finishedNaturally = true;
    return true;
  }

  return false;
}
