import type { LanguageModel, LocalModel } from "@/ipc/types";
import type {
  LargeLanguageModel,
  ModelSelection,
  UserSettings,
} from "@/lib/schemas";
import { createModelSelection, getModelPreferenceKey } from "@/lib/modelEffort";
import {
  AUTO_SIDEKICK_DISPLAY_NAME,
  isAutoSidekickModel,
} from "@/lib/autoSidekick";
import {
  MANAGED_PROVIDER_ID,
  MANAGED_FAST_MODEL_ID,
} from "@/shared/managed_models";
import i18n from "@/i18n";

export function getSelectedModelPresentation({
  settings,
  selectedModel,
  chat,
  modelsByProviders,
  codexModels,
  claudeModels,
  ollamaModels,
  lmStudioModels,
}: {
  settings: Pick<UserSettings, "modelEffortPreferences">;
  selectedModel: LargeLanguageModel;
  chat: { modelSelection?: ModelSelection | null } | null | undefined;
  modelsByProviders: Record<string, LanguageModel[]> | undefined;
  codexModels: { id: string; displayName: string }[];
  claudeModels: { id: string; displayName: string }[];
  ollamaModels: LocalModel[];
  lmStudioModels: LocalModel[];
}) {
  const getModelDisplayName = () => {
    if (selectedModel.provider === MANAGED_PROVIDER_ID) {
      return i18n.t(
        selectedModel.name === MANAGED_FAST_MODEL_ID
          ? "charehProModes.fastName"
          : "charehProModes.advancedName",
      );
    }
    if (selectedModel.provider === "codex-subscription") {
      return (
        codexModels.find((model) => model.id === selectedModel.name)
          ?.displayName ?? selectedModel.name
      );
    }
    if (selectedModel.provider === "claude-subscription") {
      return (
        claudeModels.find((model) => model.id === selectedModel.name)
          ?.displayName ?? selectedModel.name
      );
    }
    if (isAutoSidekickModel(selectedModel)) {
      return AUTO_SIDEKICK_DISPLAY_NAME;
    }
    if (selectedModel.provider === "ollama") {
      return (
        ollamaModels.find(
          (model: LocalModel) => model.modelName === selectedModel.name,
        )?.displayName || selectedModel.name
      );
    }
    if (selectedModel.provider === "lmstudio") {
      return (
        lmStudioModels.find(
          (model: LocalModel) => model.modelName === selectedModel.name,
        )?.displayName || selectedModel.name // Fallback to path if not found
      );
    }

    // For cloud models, look up in the modelsByProviders data
    if (modelsByProviders && modelsByProviders[selectedModel.provider]) {
      const customFoundModel = modelsByProviders[selectedModel.provider].find(
        (model) =>
          model.type === "custom" && model.id === selectedModel.customModelId,
      );
      if (customFoundModel) {
        return customFoundModel.displayName;
      }
      const foundModel = modelsByProviders[selectedModel.provider].find(
        (model) => model.apiName === selectedModel.name,
      );
      if (foundModel) {
        return foundModel.displayName;
      }
    }

    // Fallback if not found
    return selectedModel.name;
  };

  const selectedCatalogModel = modelsByProviders?.[
    selectedModel.provider
  ]?.find((model) =>
    selectedModel.customModelId !== undefined
      ? model.type === "custom" && model.id === selectedModel.customModelId
      : model.apiName === selectedModel.name,
  );
  const normalizedSelectedModel =
    selectedModel.customModelId === undefined &&
    selectedCatalogModel?.type === "custom" &&
    selectedCatalogModel.id !== undefined
      ? { ...selectedModel, customModelId: selectedCatalogModel.id }
      : selectedModel;
  const selectedEffortLevel = createModelSelection({
    model: selectedModel,
    catalogModel: selectedCatalogModel,
    preferredEffortLevel:
      chat?.modelSelection?.effortLevel ??
      settings.modelEffortPreferences?.[getModelPreferenceKey(selectedModel)],
  }).effortLevel;
  const modelDisplayName = getModelDisplayName();

  return { normalizedSelectedModel, selectedEffortLevel, modelDisplayName };
}
