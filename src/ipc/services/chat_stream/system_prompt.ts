import {
  getDatabaseConnection,
  projectDatabasePrompt,
} from "@/project_database/service";

import { db } from "@/db";
import { apps } from "@/db/schema";

import { eq } from "drizzle-orm";

import { constructSystemPrompt, readAiRules } from "@/prompts/system_prompt";
import { constructImplementerPrompt } from "@/prompts/local_agent_prompt";
import { detectFrameworkType } from "@/ipc/utils/framework_utils";
import { getDesignProfilePrompt } from "@/ipc/utils/theme_utils";
import { getcharehAppPath } from "@/paths/paths";

import log from "electron-log";

import { SUMMARIZE_CHAT_SYSTEM_PROMPT } from "@/prompts/summarize_chat_system_prompt";
import { SECURITY_REVIEW_SYSTEM_PROMPT } from "@/prompts/security_review_prompt";
import fs from "node:fs";
import * as path from "path";

import { hasCompletedAppBlueprintQuestionnaire } from "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler";
import { isPreCommitHookAvailable } from "@/ipc/services/pre_commit_service";

import { getAppBlueprintForChat } from "@/ipc/handlers/app_blueprint_handlers";

import {
  isBasicAgentMode,
  ischarehProEnabled,
  isTurboEditsV2Enabled,
} from "@/lib/schemas";

import { isImplementerSubagentEnabled } from "@/lib/autoSidekick";

import { readSettings } from "@/main/settings";

import { resolveImplementerCapabilityState } from "./implementer_context";
import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function prepareStreamSystemPrompt(
  bindings: Pick<
    ChatStreamBindings,
    | "updatedChat"
    | "appPath"
    | "settings"
    | "mode"
    | "freeModelMode"
    | "otherAppsCodebaseInfo"
    | "mentionedAppsCodebases"
    | "req"
    | "isAskMode"
    | "isPlanMode"
    | "attachmentDeliveryConfig"
  >,
) {
  const {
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
  } = bindings;
  const aiRules = await readAiRules(getcharehAppPath(updatedChat.app.path));

  // Get theme prompt for the app (null themeId means "no theme")
  const themePrompt = await getDesignProfilePrompt(
    updatedChat.app.designProfileJson,
    updatedChat.app.themeId,
  );
  logger.log(
    `Theme for app ${updatedChat.app.id}: ${updatedChat.app.themeId ?? "none"}, prompt length: ${themePrompt.length} chars`,
  );

  const frameworkType = detectFrameworkType(appPath);
  // Match the Explorer persona's actual tool gate so the prompt never
  // points the model at spawn_agent(persona="explorer") when that
  // persona is disabled. Code-index readiness is independent now that
  // spawn_agent replaces the old explore_code tool.
  const codeExplorerAvailable =
    ischarehProEnabled(settings) &&
    settings.enableExplorerSubagent !== false &&
    settings.agentToolConsents?.["spawn_agent"] !== "never";
  // Mirrors explore_chat_history's toolset inclusion (Pro, and not
  // consent-"never") so the prompt never points the model at a tool
  // that isn't in the toolset. Consent is read from settings directly
  // because this module must not import the pro tool registry.
  const historyExplorerAvailable =
    ischarehProEnabled(settings) &&
    settings.agentToolConsents?.["explore_chat_history"] !== "never";
  const implementerAvailable =
    mode.mode === "local-agent" &&
    ischarehProEnabled(settings) &&
    isImplementerSubagentEnabled(settings);
  const restartAppToolAvailable =
    settings.agentToolConsents?.["restart_app"] !== "never";
  const preCommitHookAvailable =
    mode.mode === "local-agent" &&
    settings.agentToolConsents?.["run_pre_commit"] !== "never" &&
    (await isPreCommitHookAvailable(appPath));
  const reinstallAndRestartAppToolAvailable =
    settings.agentToolConsents?.["reinstall_and_restart_app"] !== "never";
  const runBuildToolAvailable =
    settings.agentToolConsents?.["run_build"] !== "never";
  const planningQuestionnaireAvailable =
    settings.agentToolConsents?.["planning_questionnaire"] !== "never";
  const appBlueprint = getAppBlueprintForChat(updatedChat.id);
  const hasAppBlueprint = Boolean(appBlueprint);
  const appBlueprintQuestionnaireCompleted =
    hasCompletedAppBlueprintQuestionnaire(updatedChat.messages);
  const implementerFallbackSystemPrompt = constructImplementerPrompt(aiRules, {
    provider: (await getDatabaseConnection(updatedChat.app.id))?.provider,
    frameworkType,
    testingEnabled: Boolean(updatedChat.app.testingEnabled),
    runTestsAvailable: settings.agentToolConsents?.["run_tests"] !== "never",
    // Refresh failure disables every provider tool for the child, so
    // the fallback prompt must not advertise live provider reads.

    providerMetadataReadAvailable: false,
    databaseSchemaReadAvailable: false,
    readGuideAvailable: settings.agentToolConsents?.["read_guide"] !== "never",
  });
  const refreshImplementerContext = async () => {
    const refreshedApp =
      (await db.query.apps.findFirst({
        where: eq(apps.id, updatedChat.app.id),
      })) ?? updatedChat.app;
    const latestSettings = readSettings();
    const capabilityState = resolveImplementerCapabilityState(
      {
        ...refreshedApp,
        databaseProvider: (await getDatabaseConnection(refreshedApp.id))
          ?.provider,
      },
      latestSettings,
    );
    const {
      providerMetadataReadAvailable,
      databaseSchemaReadAvailable,
      readGuideAvailable,
    } = capabilityState;
    const refreshedFrameworkType = detectFrameworkType(
      getcharehAppPath(refreshedApp.path),
    );
    return {
      databaseProvider:
        (await getDatabaseConnection(refreshedApp.id))?.provider ?? null,
      systemPrompt:
        (await projectDatabasePrompt(refreshedApp.id)) +
        "\n\n" +
        constructImplementerPrompt(aiRules, {
          provider: (await getDatabaseConnection(refreshedApp.id))?.provider,
          frameworkType: refreshedFrameworkType,
          testingEnabled: Boolean(refreshedApp.testingEnabled),
          runTestsAvailable:
            latestSettings.agentToolConsents?.["run_tests"] !== "never",

          providerMetadataReadAvailable,
          databaseSchemaReadAvailable,
          readGuideAvailable,
        }),

      frameworkType: refreshedFrameworkType,
      testingEnabled: Boolean(refreshedApp.testingEnabled),
    };
  };

  // Migration on read converts "agent" to "build", so no need to check for it here
  let systemPrompt = constructSystemPrompt({
    aiRules,
    chatMode: mode.mode,
    enableTurboEditsV2: isTurboEditsV2Enabled(settings),
    themePrompt,
    basicAgentMode: isBasicAgentMode(settings),
    freeModelMode,
    frameworkType,

    enableAppBlueprint:
      settings.enableAppBlueprint && updatedChat.app.needsAppBlueprint,
    hasAppBlueprint,
    planningQuestionnaireAvailable,
    appBlueprintQuestionnaireCompleted,
    appBlueprint,
    codeExplorerAvailable,
    historyExplorerAvailable,
    implementerAvailable,
    testingEnabled: !!updatedChat.app?.testingEnabled,
    preCommitHookAvailable,
    restartAppToolAvailable,
    reinstallAndRestartAppToolAvailable,
    runBuildToolAvailable,
  });

  // Add information for any legacy caller that still injects full
  // referenced-app codebases.
  //
  // Tool-backed modes don't need anything in the system prompt —
  // handleLocalAgentStream injects a `<system-reminder>` into the
  // user's latest message so the system prompt stays static.
  if (otherAppsCodebaseInfo) {
    const mentionedAppsList = mentionedAppsCodebases
      .map(({ appName }) => appName)
      .join(", ");

    systemPrompt += `\n\n# Referenced Apps\nThe user has mentioned the following apps in their prompt: ${mentionedAppsList}. Their codebases have been included in the context for your reference. When referring to these apps, you can understand their structure and code to provide better assistance, however you should NOT edit the files in these referenced apps. The referenced apps are NOT part of the current app and are READ-ONLY.`;
  }

  const isSecurityReviewIntent = req.prompt.startsWith("/security-review");
  if (isSecurityReviewIntent) {
    systemPrompt = SECURITY_REVIEW_SYSTEM_PROMPT;
    try {
      const appPath = getcharehAppPath(updatedChat.app.path);
      const rulesPath = path.join(appPath, "SECURITY_RULES.md");
      let securityRules = "";

      await fs.promises.access(rulesPath);
      securityRules = await fs.promises.readFile(rulesPath, "utf8");

      if (securityRules && securityRules.trim().length > 0) {
        systemPrompt +=
          "\n\n# Project-specific security rules:\n" + securityRules;
      }
    } catch (error) {
      // Best-effort: if reading rules fails, continue without them
      logger.info("Failed to read security rules", error);
    }
  }

  systemPrompt +=
    "\n\n" +
    (await projectDatabasePrompt(updatedChat.app.id, {
      readOnly: isAskMode || isPlanMode,
    }));
  const isSummarizeIntent = req.prompt.startsWith("Summarize from chat-id=");
  if (isSummarizeIntent) {
    systemPrompt = SUMMARIZE_CHAT_SYSTEM_PROMPT;
  }

  if (attachmentDeliveryConfig.addSystemCopyInstructions) {
    systemPrompt += `

When files are attached to this conversation for upload to the codebase, copy them into the project using this exact format:

<chareh-copy from="/absolute/path/to/.chareh/media/source.ext" to="path/to/destination/filename.ext" description="Upload file to codebase"></chareh-copy>

Use the attached file path from the user's message as the \`from\` value. Choose an appropriate project-relative \`to\` path.

`;
  }

  if (attachmentDeliveryConfig.addSystemVisionInstructions) {
    systemPrompt += `

# Image Analysis Instructions
This conversation includes one or more image attachments. When the user uploads images:
1. If the user explicitly asks for analysis, description, or information about the image, please analyze the image content.
2. Describe what you see in the image if asked.
3. You can use images as references when the user has coding or design-related questions.
4. For diagrams or wireframes, try to understand the content and structure shown.
5. For screenshots of code or errors, try to identify the issue or explain the code.
`;
  }

  return {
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
  };
}
