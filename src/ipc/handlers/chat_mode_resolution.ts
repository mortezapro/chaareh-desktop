import {
  type ChatMode,
  type LargeLanguageModel,
  type UserSettings,
} from "@/lib/schemas";
import {
  normalizeStoredChatMode,
  resolveChatMode,
  type ChatModeResolution,
} from "@/lib/chatMode";
import {
  FREE_PRO_BUILD_MODE_ERROR,
  getFreeProCompatibleChatMode,
  isFreeProBuildModeCombination,
} from "@/lib/freeProModel";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { readSettings } from "@/main/settings";
import { PROVIDER_TO_ENV_VAR } from "@/ipc/shared/language_model_constants";
import { getEnvVar } from "@/ipc/utils/read_env";

/**
 * Codex subscription turns are executed by the Codex App Server, not by the
 * AI SDK provider clients.  Keep this small predicate in shared code so both
 * renderer previews and the authoritative main-process admission path can
 * apply the same compatibility rule.
 */
export function isCodexSubscriptionModel(model: LargeLanguageModel): boolean {
  return model.provider === "codex-subscription";
}

export function isClaudeSubscriptionModel(model: LargeLanguageModel): boolean {
  return model.provider === "claude-subscription";
}

export function isSubscriptionModel(model: LargeLanguageModel): boolean {
  return isCodexSubscriptionModel(model) || isClaudeSubscriptionModel(model);
}

export const CODEX_SUBSCRIPTION_MODE_ERROR =
  "ChatGPT Plus / Codex models do not support Plan mode. Switch to Agent, Build, or Ask mode.";

export { normalizeStoredChatMode };

export function assertChatModeCompatibleWithModel(
  settings: UserSettings,
  chatMode: ChatMode,
): void {
  if (
    isSubscriptionModel(settings.selectedModel) &&
    chatMode !== "local-agent" &&
    chatMode !== "ask" &&
    chatMode !== "build"
  ) {
    throw new charehError(
      CODEX_SUBSCRIPTION_MODE_ERROR,
      charehErrorKind.Precondition,
    );
  }
  if (isFreeProBuildModeCombination(settings.selectedModel, chatMode)) {
    throw new charehError(
      FREE_PRO_BUILD_MODE_ERROR,
      charehErrorKind.Precondition,
    );
  }
}

export async function resolveChatModeForTurn({
  storedChatMode,
  requestedChatMode,
  settings = readSettings(),
}: {
  storedChatMode: string | null | undefined;
  requestedChatMode?: ChatMode | null;
  settings?: UserSettings;
}): Promise<ChatModeResolution & { settings: UserSettings }> {
  const modeForTurn =
    requestedChatMode === undefined ? storedChatMode : requestedChatMode;
  const normalizedChatMode = normalizeStoredChatMode(modeForTurn);
  const envVars = getChatModeEnvVars();

  const resolution = resolveChatMode({
    storedChatMode: modeForTurn,
    settings,
    envVars,
  });

  return {
    ...resolution,
    mode:
      normalizedChatMode === null
        ? getFreeProCompatibleChatMode(settings.selectedModel, resolution.mode)
        : resolution.mode,
    settings,
  };
}

export async function getInitialChatModeForNewChat(
  initialChatMode?: ChatMode,
): Promise<ChatMode | null> {
  return initialChatMode ?? null;
}

function getChatModeEnvVars(): Record<string, string | undefined> {
  const envVarNames = new Set([
    ...Object.values(PROVIDER_TO_ENV_VAR),
    "AZURE_RESOURCE_NAME",
  ]);

  return Object.fromEntries(
    [...envVarNames].map((envVarName) => [envVarName, getEnvVar(envVarName)]),
  );
}
