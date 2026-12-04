import {
  getDatabaseConnection,
  projectDatabasePrompt,
} from "@/project_database/service";
import { db } from "../../db";
import { chats } from "../../db/schema";
import { eq } from "drizzle-orm";
import {
  constructSystemPrompt,
  readAiRules,
} from "../../prompts/system_prompt";
import { getDesignProfilePrompt } from "../utils/theme_utils";

import { getcharehAppPath } from "../../paths/paths";
import { detectFrameworkType } from "../utils/framework_utils";
import log from "electron-log";

import { TokenCountParams, TokenCountResult } from "@/ipc/types";
import { estimateTokens, getContextWindow } from "../utils/token_utils";
import { createLoggedHandler } from "./safe_handle";
import { readSettings } from "@/main/settings";
import {
  normalizeModelSelection,
  resolveDefaultModelSelection,
} from "@/ipc/utils/model_effort";
import { extractMentionedAppsCodebasesFromPrompt } from "../utils/mention_apps";
import {
  ischarehProEnabled,
  isBasicAgentMode,
  isLocalAgentBackedMode,
  isTurboEditsV2Enabled,
} from "@/lib/schemas";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { resolveChatModeForTurn } from "./chat_mode_resolution";
import { isImplementerSubagentEnabled } from "@/lib/autoSidekick";
import { estimateAgentToolTokens } from "@/desktop-features/main/ipc/handlers/local_agent/tool_definitions";
import {
  buildChatMessageHistory,
  hasCompletedAppBlueprintQuestionnaire,
} from "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler";
import { getCachedMcpToolDefs } from "@/desktop-features/main/ipc/handlers/local_agent/tools/mcp_type_defs";

import { getAppBlueprintForChat } from "./app_blueprint_handlers";

const logger = log.scope("token_count_handlers");

const handle = createLoggedHandler(logger);

export function registerTokenCountHandlers() {
  handle(
    "chat:count-tokens",
    async (event, req: TokenCountParams): Promise<TokenCountResult> => {
      const chat = await db.query.chats.findFirst({
        where: eq(chats.id, req.chatId),
        with: {
          messages: {
            orderBy: (messages, { asc }) => [
              asc(messages.createdAt),
              asc(messages.id),
            ],
          },
          app: true,
        },
      });

      if (!chat) {
        throw new charehError(
          `Chat not found: ${req.chatId}`,
          charehErrorKind.NotFound,
        );
      }

      // Count input tokens
      const inputTokens = estimateTokens(req.input);

      const storedSettings = readSettings();
      const selectedModel = chat.modelSelection
        ? await normalizeModelSelection(chat.modelSelection)
        : await resolveDefaultModelSelection(storedSettings);
      const { mode: selectedChatMode } = await resolveChatModeForTurn({
        storedChatMode: chat.chatMode,
        settings: { ...storedSettings, selectedModel },
      });
      const settings = {
        ...storedSettings,
        selectedModel,
        selectedChatMode,
      };
      const willUseLocalAgentStream = isLocalAgentBackedMode(selectedChatMode);
      const messageHistoryTokens = willUseLocalAgentStream
        ? estimateTokens(JSON.stringify(buildChatMessageHistory(chat.messages)))
        : estimateTokens(
            chat.messages.map((message) => message.content).join(""),
          );

      // Count system prompt tokens
      // Migration on read converts "agent" to "build", so no need to check for it here
      const themePrompt = await getDesignProfilePrompt(
        chat.app?.designProfileJson,
        chat.app?.themeId ?? null,
      );
      const frameworkType = detectFrameworkType(
        getcharehAppPath(chat.app.path),
      );
      const enableAppBlueprint =
        settings.enableAppBlueprint === true && chat.app.needsAppBlueprint;
      const appBlueprint = getAppBlueprintForChat(chat.id);
      const hasAppBlueprint = Boolean(appBlueprint);
      const planningQuestionnaireAvailable =
        settings.agentToolConsents?.["planning_questionnaire"] !== "never";
      const appBlueprintQuestionnaireCompleted =
        hasCompletedAppBlueprintQuestionnaire(chat.messages);
      let systemPrompt = constructSystemPrompt({
        aiRules: await readAiRules(getcharehAppPath(chat.app.path)),
        chatMode: selectedChatMode === "ask" ? "local-agent" : selectedChatMode,
        enableTurboEditsV2: isTurboEditsV2Enabled(settings),
        themePrompt,
        readOnly: selectedChatMode === "ask",
        frameworkType,

        implementerAvailable:
          selectedChatMode === "local-agent" &&
          ischarehProEnabled(settings) &&
          isImplementerSubagentEnabled(settings),
        testingEnabled: !!chat.app?.testingEnabled,
        enableAppBlueprint,
        hasAppBlueprint,
        planningQuestionnaireAvailable,
        appBlueprintQuestionnaireCompleted,
        appBlueprint,
      });
      systemPrompt +=
        "\n\n" +
        (await projectDatabasePrompt(chat.app.id, {
          readOnly: selectedChatMode === "ask" || selectedChatMode === "plan",
        }));
      const ischarehPro = ischarehProEnabled(settings);
      const mcpToolDefs =
        selectedChatMode === "local-agent" ? getCachedMcpToolDefs() : [];
      const toolDefinitionTokens = await estimateAgentToolTokens({
        databaseProvider: (await getDatabaseConnection(chat.app.id))?.provider,
        toolProfile: selectedChatMode === "build" ? "build" : "agent",
        readOnly: selectedChatMode === "ask",
        planModeOnly: selectedChatMode === "plan",
        basicAgentMode:
          selectedChatMode === "local-agent" && isBasicAgentMode(settings),
        enableAppBlueprint,
        ischarehPro,
        frameworkType,

        testingEnabled: !!chat.app.testingEnabled,
        canUseExplorerSubagent:
          selectedChatMode !== "build" &&
          ischarehPro &&
          settings.enableExplorerSubagent !== false,
        canUseImplementerSubagent:
          selectedChatMode === "local-agent" &&
          ischarehPro &&
          isImplementerSubagentEnabled(settings),
        mcpToolDefs,
        canUseAdvancedSubagentTools:
          selectedChatMode === "local-agent" &&
          ischarehPro &&
          settings.enableAdvancedSubagents === true,
        runTypeScriptForWholeProject:
          settings.runTypeScriptForWholeProject === true,
      });
      const systemPromptTokens =
        estimateTokens(systemPrompt) + toolDefinitionTokens;

      // Tool-backed modes inspect the current app on demand, so they do not
      // inject the full codebase into the initial request.
      const codebaseTokens = 0;

      // Tool-backed modes reach referenced apps via tool calls rather than
      // injecting full codebases into the prompt, so mentioned apps contribute
      // ~0 tokens upfront. Match the extraction behavior in chat_stream_handlers
      // so the UI estimate tracks what's actually sent.
      let mentionedAppsTokens = 0;
      if (!willUseLocalAgentStream) {
        const mentionedAppsCodebases =
          await extractMentionedAppsCodebasesFromPrompt(
            req.input,
            chat.app?.id, // Exclude current app
          );

        if (mentionedAppsCodebases.length > 0) {
          const mentionedAppsContent = mentionedAppsCodebases
            .map(
              ({ appName, codebaseInfo }) =>
                `\n\n=== Referenced App: ${appName} ===\n${codebaseInfo}`,
            )
            .join("");

          mentionedAppsTokens = estimateTokens(mentionedAppsContent);

          logger.debug(
            `Extracted ${mentionedAppsCodebases.length} mentioned app codebases, tokens: ${mentionedAppsTokens}`,
          );
        }
      }

      // Calculate total tokens
      const totalTokens =
        messageHistoryTokens +
        inputTokens +
        systemPromptTokens +
        codebaseTokens +
        mentionedAppsTokens;

      // Find the last assistant message since totalTokens is only set on assistant messages
      const lastAssistantMessage = [...chat.messages]
        .reverse()
        .find((m) => m.role === "assistant");
      const actualMaxTokens = lastAssistantMessage?.maxTokensUsed ?? null;

      return {
        estimatedTotalTokens: totalTokens,
        actualMaxTokens,
        messageHistoryTokens,
        codebaseTokens,
        mentionedAppsTokens,
        inputTokens,
        systemPromptTokens,
        contextWindow: await getContextWindow(selectedModel),
      };
    },
  );
}
