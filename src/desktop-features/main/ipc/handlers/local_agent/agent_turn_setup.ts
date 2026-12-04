import { hasCompletedAppBlueprintQuestionnaire } from "./agent_stream_policy";

import { registerLocalAgentTools } from "./agent_tool_registration";
import { getDatabaseConnection } from "@/project_database/service";

import { MANAGED_PROVIDER } from "@/ipc/utils/managed_ai";

import { ModelMessage } from "ai";
import log from "electron-log";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import { ischarehProEnabled, isBasicAgentMode } from "@/lib/schemas";
import type { SqlConsentMetadata } from "@/shared/sqlConsentMetadata";
import { isFreeProModel } from "@/lib/freeProModel";

import { detectFrameworkType } from "@/ipc/utils/framework_utils";

import { getModelClient } from "@/ipc/utils/get_model_client";

import { broadcastToRegisteredWindows } from "@/ipc/utils/window_broadcast";

import { AgentToolName, requireAgentToolConsent } from "./tool_definitions";

import { createMutationActivityOwner } from "./subagents/mutation_activity_tracker";

import { isImplementerSubagentEnabled } from "@/lib/autoSidekick";

import {
  AgentContext,
  UserMessageContentPart,
  FileEditTracker,
} from "./tools/types";

import { loadTodos } from "./todo_persistence";
import { ensurecharehGitignored } from "@/ipc/handlers/gitignoreUtils";

import {
  normalizeToolCallIdsForOpenAIResponses,
  shouldNormalizeToolCallIdsForOpenAIResponses,
} from "@/ipc/utils/ai_messages_utils";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function prepareAgentTools(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "settings"
    | "selectedModel"
    | "turn"
    | "appPath"
    | "chat"
    | "readOnly"
    | "planModeOnly"
    | "event"
    | "referencedApps"
    | "freeModelMode"
    | "mutationTurnId"
    | "placeholderMessageId"
    | "req"
    | "spawnedSubagentThreadIds"
    | "spawnedImplementerThreadIds"
    | "cancelledImplementerNames"
    | "deliveredExplorerThreadIds"
    | "charehRequestId"
    | "refreshImplementerContext"
    | "implementerFallbackSystemPrompt"
    | "preCommitHookAvailable"
    | "buildMode"
    | "sendPreview"
    | "commitToolXml"
    | "sendChunk"
    | "abortController"
    | "pendingUserMessages"
    | "warningMessages"
    | "toolProfile"
  >,
) {
  const {
    settings,
    selectedModel,
    turn,
    appPath,
    readOnly,
    planModeOnly,
    event,
    referencedApps,
    freeModelMode,
    mutationTurnId,
    placeholderMessageId,
    req,
    spawnedSubagentThreadIds,
    spawnedImplementerThreadIds,
    cancelledImplementerNames,
    deliveredExplorerThreadIds,
    charehRequestId,
    refreshImplementerContext,
    implementerFallbackSystemPrompt,
    preCommitHookAvailable,
    buildMode,
    sendPreview,
    commitToolXml,
    sendChunk,
    abortController,
    pendingUserMessages,
    warningMessages,
    toolProfile,
  } = bindings;

  // Get model client
  const { modelClient, runtimeModel } = await getModelClient(
    settings.selectedModel,
    settings,
    selectedModel,
  );
  const normalizeToolCallIdsForTarget = <T extends ModelMessage>(
    messages: T[],
  ): T[] =>
    shouldNormalizeToolCallIdsForOpenAIResponses(
      runtimeModel.provider,
      runtimeModel.name,
    )
      ? normalizeToolCallIdsForOpenAIResponses(messages)
      : messages;

  // Load persisted todos from a previous turn (if any)
  turn.persistedTodos = await loadTodos(appPath, bindings.chat.id);
  // Ensure .chareh/ is gitignored (idempotent; also done by compaction/plans)
  // Skip in read-only/plan-only mode to avoid modifying the workspace
  if (!readOnly && !planModeOnly) {
    await ensurecharehGitignored(appPath).catch((err: unknown) =>
      logger.warn("Failed to ensure .chareh gitignored:", err),
    );
  }
  if (turn.persistedTodos.length > 0) {
    // Emit loaded todos to the renderer so the UI shows them immediately
    broadcastToRegisteredWindows(event.sender, "agent-tool:todos-update", {
      chatId: bindings.chat.id,
      todos: turn.persistedTodos,
    });
  }

  // Build tool execute context
  const fileEditTracker: FileEditTracker = Object.create(null);
  const referencedAppsMap = new Map(
    referencedApps.map((ref) => [ref.appName.toLowerCase(), ref.appPath]),
  );
  const effectiveFreeModelMode =
    freeModelMode ?? isFreeProModel(settings.selectedModel);
  const ctx: AgentContext = {
    managedModelSelection:
      selectedModel.provider === MANAGED_PROVIDER ? selectedModel : undefined,
    mutationActivityOwner: (turn.rootMutationOwner =
      createMutationActivityOwner({
        appId: bindings.chat.app.id,
        turnId: mutationTurnId,
        chatId: bindings.chat.id,
        actorRunId: `root:${placeholderMessageId}`,
      })),
    event,
    appId: bindings.chat.app.id,
    appPath,
    referencedApps: referencedAppsMap,
    chatId: bindings.chat.id,
    planAcceptInNewChat: req.planAcceptInNewChat,
    databaseProvider:
      (await getDatabaseConnection(bindings.chat.app.id))?.provider ?? null,

    frameworkType: detectFrameworkType(appPath),
    messageId: placeholderMessageId,

    spawnedSubagentThreadIds,
    spawnedImplementerThreadIds,
    cancelledImplementerNames,
    deliveredExplorerThreadIds,
    todos: turn.persistedTodos,
    charehRequestId,
    fileEditTracker,
    refreshImplementerContext,
    implementerFallbackSystemPrompt,

    preCommitHookAvailable,
    testingEnabled: Boolean(bindings.chat.app.testingEnabled),
    testRunAttempts: new Map(),
    appBlueprintQuestionnaireCompleted: hasCompletedAppBlueprintQuestionnaire(
      bindings.chat.messages,
    ),
    ischarehPro: ischarehProEnabled(settings),
    canUseExplorerSubagent:
      !buildMode &&
      ischarehProEnabled(settings) &&
      settings.enableExplorerSubagent !== false &&
      settings.agentToolConsents?.spawn_agent !== "never",
    canUseImplementerSubagent:
      !buildMode &&
      ischarehProEnabled(settings) &&
      isImplementerSubagentEnabled(settings) &&
      !readOnly &&
      !planModeOnly,
    canUseAdvancedSubagentTools:
      !buildMode &&
      ischarehProEnabled(settings) &&
      settings.enableAdvancedSubagents === true,
    runTypeScriptForWholeProject:
      settings.runTypeScriptForWholeProject === true,
    freeModelMode: effectiveFreeModelMode,
    onXmlStream: (accumulatedXml: string) => {
      // Stream the in-progress tool XML as a sidecar preview overlay.
      // Does NOT enter `message.content` or `fullResponse` — the patch
      // protocol stays strictly append-only. buildXml output (which
      // rewrites the prefix every JSON delta as attribute values grow)
      // therefore can't perturb the streaming-patch base.
      turn.streamingPreview = accumulatedXml;
      sendPreview(turn.streamingPreview);
    },
    onXmlComplete: (finalXml: string) => {
      // Commit final XML to fullResponse and clear the preview overlay.
      commitToolXml(finalXml);
    },
    resyncResponseFromDb: async () => {
      const row = await db.query.messages.findFirst({
        where: eq(messages.id, placeholderMessageId),
      });
      if (
        typeof row?.content !== "string" ||
        row.content === turn.fullResponse
      ) {
        return;
      }
      turn.fullResponse = row.content;
      // The rewrite diverges inside the tail rather than appending, so this
      // escalates to a full-messages send — which is what the renderer needs
      // to pick up the card's new state mid-stream.
      sendChunk(turn.fullResponse);
    },
    requireConsent: async (params: {
      toolName: string;
      toolDescription?: string | null;
      inputPreview?: string | null;
      metadata?: SqlConsentMetadata | null;
      abortSignal?: AbortSignal;
      subagent?: {
        threadId: string;
        persona: "explorer" | "implementer";
        taskName: string;
      };
    }) => {
      return requireAgentToolConsent(event, {
        chatId: bindings.chat.id,
        toolName: params.toolName as AgentToolName,
        toolDescription: params.toolDescription,
        inputPreview: params.inputPreview,
        metadata: params.metadata,
        subagent: params.subagent,
        abortSignal: params.abortSignal ?? abortController.signal,
      });
    },
    appendUserMessage: (content: UserMessageContentPart[]) => {
      pendingUserMessages.push(content);
    },
    onUpdateTodos: (todos) => {
      broadcastToRegisteredWindows(event.sender, "agent-tool:todos-update", {
        chatId: bindings.chat.id,
        todos,
      });
    },
    onWarningMessage: (message) => {
      warningMessages.push(message);
    },
    onAttachmentAccess: () => {
      turn.usedAttachmentAccessTool = true;
    },
    abortSignal: abortController.signal,
    reinstallAndRestartAppToolAvailable:
      !readOnly &&
      !planModeOnly &&
      settings.agentToolConsents?.["reinstall_and_restart_app"] !== "never",
  };

  // Read-only mode includes only read-only tools (MCP tools are skipped since
  // we can't tell if they modify state); plan mode includes only planning tools.
  const buildOptions = {
    toolProfile,
    readOnly,
    planModeOnly,
    basicAgentMode: !readOnly && !planModeOnly && isBasicAgentMode(settings),
    freeModelMode: effectiveFreeModelMode,
    enableAppBlueprint:
      settings.enableAppBlueprint && bindings.chat.app.needsAppBlueprint,
  };
  const { agentTools, mcpToolsForRegistration } = await registerLocalAgentTools(
    event,
    ctx,
    settings,
    buildOptions,
  );

  return {
    ctx,
    fileEditTracker,
    modelClient,
    normalizeToolCallIdsForTarget,
    agentTools,
    mcpToolsForRegistration,
  };
}
