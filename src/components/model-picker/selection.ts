import type { LanguageModel } from "@/ipc/types";
import type {
  ChatMode,
  LargeLanguageModel,
  ModelSelection,
  UserSettings,
} from "@/lib/schemas";
import { createModelSelection, getModelPreferenceKey } from "@/lib/modelEffort";
import { addRecentModel } from "@/lib/recentModels";
import {
  AUTO_SIDEKICK_CHAT_MODE,
  isAutoSidekickModel,
} from "@/lib/autoSidekick";
import {
  FREE_PRO_MODEL_FALLBACK_CHAT_MODE,
  isFreeProBuildModeCombination,
  isFreeProModel,
} from "@/lib/freeProModel";

export interface ModelSelectParams {
  model: LargeLanguageModel;
  catalogModel?: LanguageModel | null;
  effortLevel?: string;
  rememberEffort?: boolean;
}

export interface ModelSelectionPlan {
  modelSelection: ModelSelection;
  chatUpdate?: { modelSelection: ModelSelection; chatMode?: ChatMode };
  settingsUpdate?: Partial<UserSettings>;
}

/** Decide the writes before performing any IPC, so chat and global defaults stay separate. */
export function planModelSelection({
  settings,
  selectedMode,
  establishedChat,
  recentModels,
  model,
  catalogModel,
  effortLevel,
  rememberEffort = false,
}: ModelSelectParams & {
  settings: Pick<
    UserSettings,
    "recentModels" | "modelEffortPreferences" | "defaultChatMode"
  >;
  selectedMode: ChatMode;
  establishedChat: boolean;
  recentModels: LargeLanguageModel[];
}): ModelSelectionPlan {
  const modelSelection = createModelSelection({
    model,
    catalogModel,
    preferredEffortLevel:
      effortLevel ??
      settings.modelEffortPreferences?.[getModelPreferenceKey(model)],
  });
  const fallbackChatMode = isAutoSidekickModel(model)
    ? AUTO_SIDEKICK_CHAT_MODE
    : isFreeProBuildModeCombination(model, selectedMode)
      ? FREE_PRO_MODEL_FALLBACK_CHAT_MODE
      : undefined;
  const preferenceUpdate = rememberEffort
    ? {
        modelEffortPreferences: {
          ...settings.modelEffortPreferences,
          [getModelPreferenceKey(model)]: modelSelection.effortLevel,
        },
      }
    : {};
  const recentModelsUpdate =
    model.provider === "auto"
      ? settings.recentModels === undefined && recentModels.length > 0
        ? { recentModels }
        : {}
      : { recentModels: addRecentModel(recentModels, model) };
  if (establishedChat) {
    return {
      modelSelection,
      chatUpdate: {
        modelSelection,
        ...(fallbackChatMode ? { chatMode: fallbackChatMode } : {}),
      },
      settingsUpdate:
        rememberEffort ||
        model.provider !== "auto" ||
        "recentModels" in recentModelsUpdate
          ? { ...preferenceUpdate, ...recentModelsUpdate }
          : undefined,
    };
  }
  return {
    modelSelection,
    settingsUpdate: {
      selectedModel: model,
      ...preferenceUpdate,
      ...recentModelsUpdate,
      ...(fallbackChatMode ? { selectedChatMode: fallbackChatMode } : {}),
      ...(isFreeProModel(model) && settings.defaultChatMode === "build"
        ? { defaultChatMode: FREE_PRO_MODEL_FALLBACK_CHAT_MODE }
        : {}),
    },
  };
}
