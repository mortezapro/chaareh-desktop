import { projectDatabasePrompt } from "@/project_database/service";

import { constructSystemPrompt } from "@/prompts/system_prompt";

import log from "electron-log";

import { handleLocalAgentStream } from "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler";

import { hasScriptReadableAttachment } from "@/ipc/utils/chat_attachment_utils";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function runNativeStream(
  bindings: Pick<
    ChatStreamBindings,
    | "isAskMode"
    | "aiRules"
    | "themePrompt"
    | "freeModelMode"
    | "codeExplorerAvailable"
    | "historyExplorerAvailable"
    | "updatedChat"
    | "isPlanMode"
    | "event"
    | "req"
    | "abortController"
    | "placeholderAssistantMessage"
    | "state"
    | "isSummarizeIntent"
    | "chatMessages"
    | "settings"
    | "selection"
    | "referencedAppsForAgent"
    | "storedAttachments"
    | "isBuildMode"
    | "isSecurityReviewIntent"
    | "systemPrompt"
    | "isLocalAgentMode"
    | "preCommitHookAvailable"
    | "refreshImplementerContext"
    | "implementerFallbackSystemPrompt"
  >,
) {
  const {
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
  } = bindings;
  // Handle ask mode: use local-agent in read-only mode
  // This gives users access to code reading tools while in ask mode
  // Ask mode does not consume free agent quota
  if (isAskMode) {
    // Reconstruct system prompt for local-agent read-only mode
    let readOnlySystemPrompt = constructSystemPrompt({
      aiRules,
      chatMode: "local-agent",
      enableTurboEditsV2: false,
      themePrompt,
      readOnly: true,
      freeModelMode,
      codeExplorerAvailable,
      historyExplorerAvailable,
    });
    readOnlySystemPrompt +=
      "\n\n" +
      (await projectDatabasePrompt(updatedChat.app.id, {
        readOnly: isAskMode || isPlanMode,
      }));

    // Return value indicates success/failure for quota tracking.
    // Ask mode doesn't consume quota, but we still capture it for
    // consistent error handling.
    const streamSuccess = await handleLocalAgentStream(
      event,
      req,
      abortController,
      {
        placeholderMessageId: placeholderAssistantMessage.id,
        // Note: this is using the read-only system prompt rather than the
        // regular system prompt which gets overrides for special intents
        // like summarize chat, security review, etc.
        //
        // This is OK because those intents should always happen in a new chat
        // and new chats will default to non-ask modes.
        systemPrompt: readOnlySystemPrompt,
        charehRequestId: state.charehRequestId ?? "[no-request-id]",
        readOnly: true,
        messageOverride: isSummarizeIntent ? chatMessages : undefined,
        settingsOverride: settings,
        modelSelectionOverride: selection.selectedModel,
        freeModelMode,
        referencedApps: referencedAppsForAgent,
        currentTurnHasOnDiskAttachment:
          hasScriptReadableAttachment(storedAttachments),
      },
    );
    if (!streamSuccess) {
      logger.warn("Ask mode local agent stream did not complete successfully");
    }
    state.finishedNaturally = streamSuccess;
    return true;
  }

  // Handle plan mode: use local-agent with plan tools only
  // Plan mode is for requirements gathering and creating implementation plans
  if (isPlanMode) {
    // Reconstruct system prompt for plan mode
    let planModeSystemPrompt = constructSystemPrompt({
      aiRules,
      chatMode: "plan",
      enableTurboEditsV2: false,
      themePrompt,
      freeModelMode,
    });
    planModeSystemPrompt +=
      "\n\n" +
      (await projectDatabasePrompt(updatedChat.app.id, {
        readOnly: isAskMode || isPlanMode,
      }));

    state.finishedNaturally = await handleLocalAgentStream(
      event,
      req,
      abortController,
      {
        placeholderMessageId: placeholderAssistantMessage.id,
        systemPrompt: planModeSystemPrompt,
        charehRequestId: state.charehRequestId ?? "[no-request-id]",
        planModeOnly: true,
        messageOverride: isSummarizeIntent ? chatMessages : undefined,
        settingsOverride: settings,
        modelSelectionOverride: selection.selectedModel,
        freeModelMode,
        referencedApps: referencedAppsForAgent,
        currentTurnHasOnDiskAttachment: false,
      },
    );
    return true;
  }

  // Build uses the same multi-step tool-calling loop as Agent, but with
  // a fail-closed app-building tool profile: no sub-agents, Engine tools,
  // logs, verification commands, sandbox scripts, or MCP servers.
  if (isBuildMode) {
    const readOnlyBuildTurn = isSecurityReviewIntent || isSummarizeIntent;
    state.finishedNaturally = await handleLocalAgentStream(
      event,
      req,
      abortController,
      {
        placeholderMessageId: placeholderAssistantMessage.id,
        systemPrompt,
        charehRequestId: state.charehRequestId ?? "[no-request-id]",
        readOnly: readOnlyBuildTurn,
        toolProfile: "build",
        messageOverride: isSummarizeIntent ? chatMessages : undefined,
        settingsOverride: settings,
        modelSelectionOverride: selection.selectedModel,
        freeModelMode,
        referencedApps: referencedAppsForAgent,
        currentTurnHasOnDiskAttachment:
          hasScriptReadableAttachment(storedAttachments),
      },
    );
    return true;
  }

  // Handle local-agent mode (Agent v2).
  // Referenced apps (from `@app:Name` mentions) are accessed by the
  // agent via tool calls with an `app_name` parameter — see
  // resolveTargetAppPath in the local agent tools. handleLocalAgentStream
  // injects a `<system-reminder>` into the user's latest message telling
  // the agent which `app_name` values are valid.
  if (isLocalAgentMode) {
    const streamSuccess = await handleLocalAgentStream(
      event,
      req,
      abortController,
      {
        placeholderMessageId: placeholderAssistantMessage.id,
        systemPrompt,
        charehRequestId: state.charehRequestId ?? "[no-request-id]",
        messageOverride: isSummarizeIntent ? chatMessages : undefined,
        settingsOverride: settings,
        modelSelectionOverride: selection.selectedModel,
        freeModelMode,
        preCommitHookAvailable,
        refreshImplementerContext,
        implementerFallbackSystemPrompt,

        referencedApps: referencedAppsForAgent,
        currentTurnHasOnDiskAttachment:
          hasScriptReadableAttachment(storedAttachments),
      },
    );
    if (streamSuccess) {
      state.reservedFreeAgentQuotaMessageId = null;
    }

    state.finishedNaturally = streamSuccess;
    return true;
  }

  return false;
}
