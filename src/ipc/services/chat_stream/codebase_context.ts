import { getcharehAppPath } from "@/paths/paths";

import { extractCodebase, listCodebaseFileMetadata } from "@/utils/codebase";

import { getModelClient, ModelClient } from "@/ipc/utils/get_model_client";

import log from "electron-log";

import { MAX_CHAT_TURNS_IN_CONTEXT } from "@/constants/settings_constants";

import {
  extractMentionedAppsCodebasesFromPrompt,
  persistReferencedAppIds,
  readStoredReferencedAppIds,
  resolveStickyReferencedApps,
  type MentionedAppCodebaseEntry,
  type MentionedAppReference,
} from "@/ipc/utils/mention_apps";

import {
  isClaudeSubscriptionModel,
  isSubscriptionModel,
} from "@/ipc/handlers/chat_mode_resolution";

import { recordAppSizeForSession } from "@/main/last_session_store";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function prepareStreamCodebase(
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
  >,
) {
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
  } = bindings;
  // Normal AI processing for non-test prompts
  const isCodexSubscription =
    selection.selectedModel.provider === "codex-subscription";
  const isClaudeSubscription = isClaudeSubscriptionModel(
    selection.selectedModel,
  );
  const isSubscription = isSubscriptionModel(selection.selectedModel);
  let modelClient!: ModelClient;
  let isEngineEnabled = false;
  let isSmartContextEnabled = false;
  if (!isSubscription) {
    const resolvedModelClient = await getModelClient(
      settings.selectedModel,
      settings,
      selection.selectedModel,
    );
    modelClient = resolvedModelClient.modelClient;
    isEngineEnabled = resolvedModelClient.isEngineEnabled ?? false;
    isSmartContextEnabled = resolvedModelClient.isSmartContextEnabled ?? false;
  }

  const isBuildMode = mode.mode === "build";
  const isLocalAgentMode = mode.mode === "local-agent";
  const isAskMode = mode.mode === "ask";
  const isPlanMode = mode.mode === "plan";
  const appPath = getcharehAppPath(updatedChat.app.path);
  // When we don't have smart context enabled, we
  // only include the selected components' files for codebase context.
  //
  // If we have selected components and smart context is enabled,
  // we handle this specially below.
  const chatContext =
    selectedSourceComponents.length > 0 && !isSmartContextEnabled
      ? {
          contextPaths: selectedSourceComponents.map((component) => ({
            globPath: component.relativePath,
          })),
          smartContextAutoIncludes: [],
        }
      : {
          contextPaths: [],
          smartContextAutoIncludes: [],
          excludePaths: [],
        };

  let codebaseInfo = "";
  let files: Awaited<ReturnType<typeof extractCodebase>>["files"] = [];
  if (willUseLocalAgentStream) {
    // Agent-backed modes inspect files on demand, but session diagnostics
    // still need the lightweight app-size measurement. Metadata listing
    // applies the same exclusions without reading file contents.
    const { sizeStats } = await listCodebaseFileMetadata({
      appPath,
      chatContext,
    });
    if (sizeStats) {
      recordAppSizeForSession({
        appId: updatedChat.app.id,
        ...sizeStats,
      });
    }
  } else {
    const extractedCodebase = await extractCodebase({
      appPath,
      chatContext,
      // Recorded as soon as the file list is known rather than after the
      // extract is built, so a turn that dies reading a large codebase
      // still reports the size it died on.
      onSizeStats: (sizeStats) =>
        recordAppSizeForSession({
          appId: updatedChat.app.id,
          ...sizeStats,
        }),
    });
    codebaseInfo = extractedCodebase.formattedOutput;
    files = extractedCodebase.files;
  }

  // For smart context and selected components, we will mark the selected components' files as focused.
  // This means that we don't do the regular smart context handling, but we'll allow fetching
  // additional files through <chareh-read> as needed.
  if (
    isSmartContextEnabled &&
    req.selectedComponents &&
    req.selectedComponents.length > 0
  ) {
    const selectedPaths = new Set(
      selectedSourceComponents.map((component) => component.relativePath),
    );
    for (const file of files) {
      if (selectedPaths.has(file.path)) {
        file.focused = true;
      }
    }
  }

  // Tool-backed modes reach referenced apps via tool calls (`app_name`
  // on read-only tools), so we only need name/path pairs — skip the heavy
  // full referenced-app codebase extraction entirely.
  let mentionedAppsCodebases: MentionedAppCodebaseEntry[] = [];
  let referencedAppsForAgent: MentionedAppReference[] = [];
  if (willUseLocalAgentStream) {
    // References are sticky for the rest of the chat here: carrying a
    // name/path pair costs nothing until the model actually reads from
    // it, and re-typing `@app:Name` every turn to keep tool access is a
    // trap (the mention stays visible in history after access is gone).
    const stickyReferences = await resolveStickyReferencedApps({
      prompt: req.prompt,
      persistedAppIds: readStoredReferencedAppIds(updatedChat.referencedAppIds),
      excludeCurrentAppId: updatedChat.app.id,
    });
    referencedAppsForAgent = stickyReferences.references;
    if (stickyReferences.changed) {
      // This also invalidates the chat in every window, so the composer's
      // chip row picks the reference up now rather than when the turn ends.
      await persistReferencedAppIds(req.chatId, stickyReferences.appIds);
    }
  } else {
    mentionedAppsCodebases = await extractMentionedAppsCodebasesFromPrompt(
      req.prompt,
      updatedChat.app.id, // Exclude current app
    );
    referencedAppsForAgent = mentionedAppsCodebases.map(
      ({ appName, appPath }) => ({ appName, appPath }),
    );
  }
  const useReferencedAppManifest =
    willUseLocalAgentStream && referencedAppsForAgent.length > 0;
  const effectiveAiUserPrompt =
    attachmentDeliveryConfig.useOnDiskAttachmentBlock
      ? localAgentAiUserPrompt
      : defaultAiUserPrompt;

  // Every currently selectable chat mode returns through the tool-backed
  // handlers below. This legacy full-context path is intentionally
  // dormant during the stored-response protocol migration; none of its
  // auto-approval or destructive-SQL checks are live safety boundaries.
  const isDeepContextEnabled =
    isEngineEnabled &&
    settings.enableProSmartFilesContextMode &&
    // Anything besides balanced will use deep context.
    settings.proSmartContextOption !== "balanced" &&
    referencedAppsForAgent.length === 0;
  logger.log(`isDeepContextEnabled: ${isDeepContextEnabled}`);

  // Combine current app codebase with mentioned apps' codebases.
  // In agent/ask/plan modes we skip the full codebase injection — the
  // model can read referenced apps on-demand via tool calls with `app_name`
  // instead of carrying their full contents in the system prompt.
  let otherAppsCodebaseInfo = "";
  if (mentionedAppsCodebases.length > 0 && !useReferencedAppManifest) {
    const mentionedAppsSection = mentionedAppsCodebases
      .map(
        ({ appName, codebaseInfo }) =>
          `\n\n=== Referenced App: ${appName} ===\n${codebaseInfo}`,
      )
      .join("");

    otherAppsCodebaseInfo = mentionedAppsSection;

    logger.log(
      `Added ${mentionedAppsCodebases.length} mentioned app codebases`,
    );
  }

  logger.log(`Extracted codebase information from ${appPath}`);
  logger.log(
    "codebaseInfo: length",
    codebaseInfo.length,
    "estimated tokens",
    codebaseInfo.length / 4,
  );

  // Prepare message history for the AI
  const messageHistory = updatedChat.messages.map((message) => ({
    role: message.role as "user" | "assistant" | "system",
    content: message.content,
    sourceCommitHash: message.sourceCommitHash,
    commitHash: message.commitHash,
  }));

  // The DB stores display-friendly versions (short /implement-plan= form
  // or clean <chareh-attachment> tags). Replace the last user message with the
  // full AI prompt so the model receives expanded plan content or attachment paths.
  if (implementPlanDisplayPrompt || displayUserPrompt) {
    for (let i = messageHistory.length - 1; i >= 0; i--) {
      if (messageHistory[i].role === "user") {
        messageHistory[i] = {
          ...messageHistory[i],
          content: effectiveAiUserPrompt,
        };
        break;
      }
    }
  }

  // For چاره Pro + Deep Context, we set to 200 chat turns (+1)
  // this is to enable more cache hits. Practically, users should
  // rarely go over this limit because they will hit the model's
  // context window limit.
  //
  // Limit chat history based on maxChatTurnsInContext setting
  // We add 1 because the current prompt counts as a turn.
  const maxChatTurns = isDeepContextEnabled
    ? 201
    : (settings.maxChatTurnsInContext || MAX_CHAT_TURNS_IN_CONTEXT) + 1;

  // If we need to limit the context, we take only the most recent turns
  let limitedMessageHistory = messageHistory;
  if (messageHistory.length > maxChatTurns * 2) {
    // Each turn is a user + assistant pair
    // Calculate how many messages to keep (maxChatTurns * 2)
    let recentMessages = messageHistory
      .filter((msg) => msg.role !== "system")
      .slice(-maxChatTurns * 2);

    // Ensure the first message is a user message
    if (recentMessages.length > 0 && recentMessages[0].role !== "user") {
      // Find the first user message
      const firstUserIndex = recentMessages.findIndex(
        (msg) => msg.role === "user",
      );
      if (firstUserIndex > 0) {
        // Drop assistant messages before the first user message
        recentMessages = recentMessages.slice(firstUserIndex);
      } else if (firstUserIndex === -1) {
        logger.warn(
          "No user messages found in recent history, set recent messages to empty",
        );
        recentMessages = [];
      }
    }

    limitedMessageHistory = [...recentMessages];

    logger.log(
      `Limiting chat history from ${messageHistory.length} to ${limitedMessageHistory.length} messages (max ${maxChatTurns} turns)`,
    );
  }

  return {
    isCodexSubscription,
    isClaudeSubscription,
    isSubscription,
    modelClient,
    isEngineEnabled,
    isSmartContextEnabled,
    isBuildMode,
    isLocalAgentMode,
    isAskMode,
    isPlanMode,
    appPath,
    codebaseInfo,
    files,
    mentionedAppsCodebases,
    referencedAppsForAgent,
    useReferencedAppManifest,
    effectiveAiUserPrompt,
    isDeepContextEnabled,
    otherAppsCodebaseInfo,
    limitedMessageHistory,
  };
}
