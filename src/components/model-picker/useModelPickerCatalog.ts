import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ipc } from "@/ipc/types";
import type { LargeLanguageModel, UserSettings } from "@/lib/schemas";
import { useLocalModels } from "@/hooks/useLocalModels";
import { useLocalLMSModels } from "@/hooks/useLMStudioModels";
import { useLanguageModelsByProviders } from "@/hooks/useLanguageModelsByProviders";
import { useLanguageModelProviders } from "@/hooks/useLanguageModelProviders";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_models";
import { buildModelPickerCatalog } from "./catalog";

/** React Query owns IPC data; local state only tracks completion of this menu's discovery. */
export function useModelPickerCatalog(
  open: boolean,
  settings: UserSettings | null,
  settingsLoading: boolean,
  selectedModel: LargeLanguageModel,
) {
  // Cloud models from providers
  const {
    data: modelsByProviders,
    isLoading: modelsByProvidersLoading,
    error: modelsByProvidersError,
  } = useLanguageModelsByProviders();

  const {
    data: providers,
    isLoading: providersLoading,
    error: providersError,
    isProviderSetup,
  } = useLanguageModelProviders();

  const loading = modelsByProvidersLoading || providersLoading;
  const { data: managedAvailability, isError: managedAvailabilityError } =
    useQuery({
      queryKey: ["managed-ai", "models"],
      queryFn: () => ipc.managedAI.models(),
      enabled: open,
      staleTime: 30_000,
      retry: false,
    });
  const managedModes = (modelsByProviders?.[MANAGED_PROVIDER_ID] ?? []).filter(
    (model) =>
      !managedAvailabilityError &&
      managedAvailability?.generationEnabled === true &&
      managedAvailability.models.some(
        (available) => available.id === model.apiName,
      ),
  );
  // The legacy ischarehProEnabled helper now always returns true. Match the
  // actual gateway credential requirement used by getModelClient instead.
  const hasProGatewayConnection = Boolean(
    settings?.enablecharehPro &&
    settings.providerSettings?.auto?.apiKey?.value?.trim(),
  );
  // Ollama Models Hook
  const {
    models: ollamaModels,
    loading: ollamaLoading,
    error: ollamaError,
    loadModels: loadOllamaModels,
  } = useLocalModels();

  // LM Studio Models Hook
  const {
    models: lmStudioModels,
    loading: lmStudioLoading,
    error: lmStudioError,
    loadModels: loadLMStudioModels,
  } = useLocalLMSModels();
  const [localProvidersLoaded, setLocalProvidersLoaded] = useState({
    ollama: false,
    lmstudio: false,
  });
  // Codex models are account-specific and intentionally do not participate in
  // the API-key provider catalog.  Query the main-owned App Server only while
  // the picker is open; this avoids starting it just to render the trigger.
  const { data: codexStatus, isError: codexStatusError } = useQuery({
    queryKey: ["codex-subscription", "status"],
    queryFn: () => ipc.codexSubscription.getStatus(),
    enabled: open,
    staleTime: 15_000,
  });
  const {
    data: codexModels = [],
    isLoading: codexModelsLoading,
    isError: codexModelsError,
  } = useQuery({
    queryKey: ["codex-subscription", "models"],
    queryFn: () => ipc.codexSubscription.listModels(),
    enabled: open && codexStatus?.authenticated === true,
    staleTime: 15_000,
  });
  const { data: claudeStatus, isError: claudeStatusError } = useQuery({
    queryKey: ["claude-subscription", "status"],
    queryFn: () => ipc.claudeSubscription.getStatus(),
    enabled: open,
    staleTime: 15_000,
  });
  const { data: claudeModels = [], isError: claudeModelsError } = useQuery({
    queryKey: ["claude-subscription", "models"],
    queryFn: () => ipc.claudeSubscription.listModels(),
    enabled: open && claudeStatus?.authenticated === true,
    staleTime: 15_000,
  });

  // Load models when the dropdown opens
  useEffect(() => {
    if (open) {
      let active = true;
      setLocalProvidersLoaded({ ollama: false, lmstudio: false });
      void loadOllamaModels().finally(() => {
        if (active) {
          setLocalProvidersLoaded((loaded) => ({ ...loaded, ollama: true }));
        }
      });
      void loadLMStudioModels().finally(() => {
        if (active) {
          setLocalProvidersLoaded((loaded) => ({
            ...loaded,
            lmstudio: true,
          }));
        }
      });
      return () => {
        active = false;
      };
    }
  }, [open, loadOllamaModels, loadLMStudioModels]);

  const derived = buildModelPickerCatalog({
    settings,
    settingsLoading,
    selectedModel,
    modelsByProviders,
    providers,
    isProviderSetup,
    loading,
    modelsByProvidersError,
    providersError,
    hasProGatewayConnection,
    ollamaModels,
    lmStudioModels,
    ollamaLoading,
    lmStudioLoading,
    ollamaError,
    lmStudioError,
    localProvidersLoaded,
  });
  return {
    ...derived,
    modelsByProviders,
    providers,
    loading,
    managedModes,
    isProviderSetup,
    ollamaModels,
    lmStudioModels,
    ollamaReady:
      localProvidersLoaded.ollama &&
      !ollamaLoading &&
      !ollamaError &&
      ollamaModels.length > 0,
    lmStudioReady:
      localProvidersLoaded.lmstudio &&
      !lmStudioLoading &&
      !lmStudioError &&
      lmStudioModels.length > 0,
    codexModels,
    claudeModels,
    codexAvailable: Boolean(
      codexStatus?.available &&
      codexStatus.authenticated &&
      !codexStatusError &&
      !codexModelsError &&
      codexModels.length > 0,
    ),
    claudeAvailable: Boolean(
      claudeStatus?.available &&
      claudeStatus.authenticated &&
      !claudeStatusError &&
      !claudeModelsError &&
      claudeModels.length > 0,
    ),
    codexModelsLoading,
  };
}
export type ModelPickerCatalog = ReturnType<typeof useModelPickerCatalog>;
