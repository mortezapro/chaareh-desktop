import { prepareStreamCodebase } from "./codebase_context";
import { prepareStreamSystemPrompt } from "./system_prompt";
import { prepareStreamModelHistory } from "./model_history";
import { createLegacyStreamRequester } from "./legacy_request";
import { createStreamResponseUpdater } from "./response_output";
import { runSubscriptionStream } from "./subscription_dispatch";
import { runNativeStream } from "./native_dispatch";
import { runLegacyStream } from "./legacy_generation";

import type { ChatStreamBindings } from "./bindings";
export type StreamDispatchResult =
  | { handled: true; value: number | undefined }
  | { handled: false };
export async function dispatchChatStream(
  bindings: Pick<
    ChatStreamBindings,
    | "selection"
    | "settings"
    | "mode"
    | "updatedChat"
    | "selectedSourceComponents"
    | "willUseLocalAgentStream"
    | "req"
    | "attachmentDeliveryConfig"
    | "localAgentAiUserPrompt"
    | "defaultAiUserPrompt"
    | "implementPlanDisplayPrompt"
    | "displayUserPrompt"
    | "freeModelMode"
    | "state"
    | "userMessageId"
    | "placeholderAssistantMessage"
    | "event"
    | "abortController"
    | "storedAttachments"
  >,
): Promise<StreamDispatchResult> {
  const {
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
  } = bindings;

  const {
    isCodexSubscription,
    isClaudeSubscription,
    modelClient,
    isEngineEnabled,
    isBuildMode,
    isLocalAgentMode,
    isAskMode,
    isPlanMode,
    appPath,
    codebaseInfo,
    files,
    mentionedAppsCodebases,
    referencedAppsForAgent,
    isDeepContextEnabled,
    otherAppsCodebaseInfo,
    limitedMessageHistory,
  } = await prepareStreamCodebase({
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
  });
  const {
    aiRules,
    themePrompt,
    codeExplorerAvailable,
    historyExplorerAvailable,
    preCommitHookAvailable,
    implementerFallbackSystemPrompt,
    refreshImplementerContext,
    systemPrompt,
    isSecurityReviewIntent,
    isSummarizeIntent,
  } = await prepareStreamSystemPrompt({
    updatedChat,
    appPath,
    settings,
    mode,
    freeModelMode,
    otherAppsCodebaseInfo,
    mentionedAppsCodebases,
    req,
    isAskMode,
    isPlanMode,
    attachmentDeliveryConfig,
  });
  const chatMessages = await prepareStreamModelHistory({
    isEngineEnabled,
    codebaseInfo,
    otherAppsCodebaseInfo,
    limitedMessageHistory,
    mode,
    state,
    attachmentDeliveryConfig,
    willUseLocalAgentStream,
    userMessageId,
    isSummarizeIntent,
    req,
  });
  const simpleStreamText = createLegacyStreamRequester({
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
  });
  const processResponseChunkUpdate = createStreamResponseUpdater({
    abortController,
    placeholderAssistantMessage,
    event,
    req,
  });
  if (
    await runSubscriptionStream({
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
    })
  )
    return { handled: true, value: req.chatId };
  if (
    await runNativeStream({
      isAskMode,
      aiRules,
      themePrompt,
      freeModelMode,
      codeExplorerAvailable,
      historyExplorerAvailable,
      updatedChat,
      isPlanMode,
      event,
      req,
      abortController,
      placeholderAssistantMessage,
      state,
      isSummarizeIntent,
      chatMessages,
      settings,
      selection,
      referencedAppsForAgent,
      storedAttachments,
      isBuildMode,
      isSecurityReviewIntent,
      systemPrompt,
      isLocalAgentMode,
      preCommitHookAvailable,
      refreshImplementerContext,
      implementerFallbackSystemPrompt,
    })
  )
    return { handled: true, value: undefined };
  if (
    await runLegacyStream({
      simpleStreamText,
      chatMessages,
      modelClient,
      files,
      state,
      abortController,
      req,
      processResponseChunkUpdate,
      settings,
      updatedChat,
      placeholderAssistantMessage,
    })
  )
    return { handled: true, value: req.chatId };

  return { handled: false };
}
