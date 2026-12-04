import { fastTextOutput } from "@/ipc/utils/stream_text_utils";

import {
  ModelMessage,
  streamText,
  ToolSet,
  stepCountIs,
  hasToolCall,
} from "ai";
import { db } from "@/db";
import { messages } from "@/db/schema";

import { eq } from "drizzle-orm";
import { type SmartContextMode } from "@/lib/schemas";

import type { ChatStreamErrorPayload } from "@/chat_stream/protocol";

import { CodebaseFile } from "@/utils/codebase";

import { ModelClient } from "@/ipc/utils/get_model_client";

import log from "electron-log";

import { getMaxTokens, getTemperature } from "@/ipc/utils/token_utils";

import { getProviderOptions, getAiHeaders } from "@/ipc/utils/provider_options";

import { cancelOrphanedBaseStream } from "@/ipc/utils/stream_text_utils";

import { AI_STREAMING_ERROR_MESSAGE_PREFIX } from "@/shared/texts";

import {
  processChatMessagesWithVersionedFiles as getVersionedFiles,
  VersionedFiles,
} from "@/ipc/utils/versioned_codebase_context";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export function createLegacyStreamRequester(
  bindings: Pick<
    ChatStreamBindings,
    | "systemPrompt"
    | "isEngineEnabled"
    | "state"
    | "isDeepContextEnabled"
    | "appPath"
    | "updatedChat"
    | "mentionedAppsCodebases"
    | "selection"
    | "settings"
    | "placeholderAssistantMessage"
    | "event"
    | "req"
    | "abortController"
  >,
) {
  const {
    systemPrompt,
    isEngineEnabled,
    state,
    isDeepContextEnabled,
    appPath,
    updatedChat,
    mentionedAppsCodebases,
    selection,
    settings,
    placeholderAssistantMessage,
    event,
    req,
    abortController,
  } = bindings;
  const simpleStreamText = async ({
    chatMessages,
    modelClient,
    tools,
    systemPromptOverride = systemPrompt,
    charehDisableFiles = false,
    files,
  }: {
    chatMessages: ModelMessage[];
    modelClient: ModelClient;
    files: CodebaseFile[];
    tools?: ToolSet;
    systemPromptOverride?: string;
    charehDisableFiles?: boolean;
  }) => {
    if (isEngineEnabled) {
      logger.log(
        "sending AI request to engine with request id:",
        state.charehRequestId,
      );
    } else {
      logger.log("sending AI request");
    }
    let versionedFiles: VersionedFiles | undefined;
    if (isDeepContextEnabled) {
      versionedFiles = await getVersionedFiles({
        files,
        chatMessages,
        appPath,
      });
    }
    const smartContextMode: SmartContextMode = isDeepContextEnabled
      ? "deep"
      : "balanced";
    const providerOptions = getProviderOptions({
      charehAppId: updatedChat.app.id,
      charehChatId: updatedChat.id,
      charehRequestId: state.charehRequestId,
      charehDisableFiles,
      smartContextMode,
      files,
      versionedFiles,
      mentionedAppsCodebases,
      builtinProviderId: modelClient.builtinProviderId,
      reasoningEffortProviderId: modelClient.reasoningEffortProviderId,
      modelSelection: selection.selectedModel,
    });

    const streamResult = streamText({
      headers: getAiHeaders({
        builtinProviderId: modelClient.builtinProviderId,
        charehRequestId: state.charehRequestId,
      }),
      maxOutputTokens: await getMaxTokens(settings.selectedModel),
      temperature: await getTemperature(settings.selectedModel),
      maxRetries: 2,
      model: modelClient.model,
      stopWhen: [stepCountIs(20), hasToolCall("edit-code")],
      // Avoids the SDK's O(n^2) per-chunk JSON.stringify of the full
      // accumulated text (see fastTextOutput). We read fullStream parts
      // directly and never consume partialOutput.
      output: fastTextOutput(),
      providerOptions,
      system: systemPromptOverride,
      tools,
      messages: chatMessages.filter((m) => m.content),
      onFinish: async (response) => {
        const totalTokens = response.usage?.totalTokens;

        if (typeof totalTokens === "number") {
          // We use the highest total tokens used (we are *not* accumulating)
          // since we're trying to figure it out if we're near the context limit.
          state.maxTokensUsed = Math.max(state.maxTokensUsed ?? 0, totalTokens);

          // Persist the aggregated token usage on the placeholder assistant message
          await db
            .update(messages)
            .set({ maxTokensUsed: state.maxTokensUsed })
            .where(eq(messages.id, placeholderAssistantMessage.id))
            .catch((error) => {
              logger.error(
                "Failed to save total tokens for assistant message",
                error,
              );
            });

          logger.log(
            `Total tokens used (aggregated for message ${placeholderAssistantMessage.id}): ${state.maxTokensUsed}`,
          );
        } else {
          logger.log("Total tokens used: unknown");
        }
      },
      onError: (error: any) => {
        let errorMessage = (error as any)?.error?.message;
        const responseBody = error?.error?.responseBody;
        if (errorMessage && responseBody) {
          errorMessage += "\n\nDetails: " + responseBody;
        }
        const message = errorMessage || JSON.stringify(error);
        const requestIdPrefix = isEngineEnabled
          ? `[Request ID: ${state.charehRequestId}] `
          : "";
        logger.error(
          `AI stream text error for request: ${requestIdPrefix} errorMessage=${errorMessage} error=`,
          error,
        );
        event.sender.send("chat:response:error", {
          chatId: req.chatId,
          invocationRef: req.invocationRef,
          streamId: req.streamId,
          error: `${AI_STREAMING_ERROR_MESSAGE_PREFIX}${requestIdPrefix}${message}`,
        } satisfies ChatStreamErrorPayload);
      },
      abortSignal: abortController.signal,
    });
    // Read .fullStream now (not lazily) so the SDK's `teeStream()`
    // runs synchronously, then cancel the orphaned tee branch
    // before any chunks are pumped. See `cancelOrphanedBaseStream`
    // for the underlying SDK behavior and why this is required.
    const fullStream = streamResult.fullStream;
    cancelOrphanedBaseStream(streamResult);
    // Not every caller consumes `usage`; when the user cancels the
    // stream it rejects with AbortError, so mark it handled here to
    // keep the rejection from surfacing as unhandled. Callers that
    // await it still observe the rejection.
    const usage = streamResult.usage;
    Promise.resolve(usage).catch(() => {});
    return {
      fullStream,
      usage,
    };
  };

  return simpleStreamText;
}
