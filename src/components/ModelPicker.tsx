import { useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { usePostHog } from "posthog-js/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSettings } from "@/hooks/useSettings";
import { useChatMode } from "@/hooks/useChatMode";
import { useFreeModelQuota } from "@/hooks/useFreeModelQuota";
import { ischarehProEnabled, type LargeLanguageModel } from "@/lib/schemas";
import { isFreeProLanguageModel } from "@/lib/freeProModel";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_models";
import type { LanguageModel } from "@/ipc/types";
import { ModelPickerMenu } from "./model-picker/ModelPickerMenu";
import { ManagedModelsSection } from "./model-picker/ManagedModelsSection";
import { useModelPickerCatalog } from "./model-picker/useModelPickerCatalog";
import { useModelPickerSelection } from "./model-picker/useModelPickerSelection";
import { getSelectedModelPresentation } from "./model-picker/selectedModel";
import { MODEL_MENU_WIDTH_CLASS } from "./model-picker/presentation";
import type { ModelMenuSelection } from "./model-picker/types";

export function ModelPicker() {
  const { settings, updateSettings, loading: settingsLoading } = useSettings();
  const routerState = useRouterState();
  const isChatRoute = routerState.location.pathname === "/chat";
  const chatId = routerState.location.search.id as number | undefined;
  const {
    chat,
    isLoading: chatLoading,
    selectedMode,
    setChatSelection,
  } = useChatMode(isChatRoute ? chatId : null);
  const posthog = usePostHog();
  const freeModelQuota = useFreeModelQuota();
  const [open, setOpen] = useState(false);
  const selectedModel: LargeLanguageModel = chat?.modelSelection ??
    settings?.selectedModel ?? { provider: "auto", name: "auto" };
  const catalog = useModelPickerCatalog(
    open,
    settings,
    settingsLoading,
    selectedModel,
  );
  const onModelSelect = useModelPickerSelection({
    settings,
    selectedMode,
    chatId: isChatRoute ? chatId : undefined,
    chatLoading,
    establishedChat: Boolean(
      chat && (chat.modelSelection || chat.messages.length > 0),
    ),
    recentModels: catalog.normalizedRecentModels,
    setChatSelection,
    updateSettings,
  });
  if (!settings) return null;
  const { normalizedSelectedModel, selectedEffortLevel, modelDisplayName } =
    getSelectedModelPresentation({ settings, selectedModel, chat, ...catalog });
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen)
      posthog.capture("model-picker:open", {
        ischarehPro: ischarehProEnabled(settings),
      });
  };
  const handleCloudModelSelect = (
    providerId: string,
    model: LanguageModel,
    effortLevel?: string,
  ) => {
    if (
      providerId === MANAGED_PROVIDER_ID
        ? !catalog.managedModes.some(
            (candidate) => candidate.apiName === model.apiName,
          )
        : !catalog.isVisibleCatalogModel(providerId, model)
    )
      return;
    if (
      isFreeProLanguageModel(providerId, model.apiName) &&
      freeModelQuota.isQuotaExceeded
    )
      return;
    const customModelId = model.type === "custom" ? model.id : undefined;
    void onModelSelect({
      model: {
        name: model.apiName,
        provider: providerId,
        ...(customModelId !== undefined ? { customModelId } : {}),
      },
      catalogModel: model,
      effortLevel,
      rememberEffort: effortLevel !== undefined,
    });
    setOpen(false);
  };
  const selection: ModelMenuSelection = {
    settings,
    selectedModel,
    normalizedSelectedModel,
    selectedEffortLevel,
    onModelSelect,
    onClose: () => setOpen(false),
  };
  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger
        disabled={isChatRoute && chatId != null && chatLoading}
        className="inline-flex items-center justify-center whitespace-nowrap rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border-none bg-transparent shadow-none text-foreground/80 hover:text-foreground hover:bg-muted/60 h-7 max-w-[220px] px-2 gap-1.5 cursor-pointer"
        data-testid="model-picker"
        title={modelDisplayName}
      >
        <span className="truncate">
          {modelDisplayName === "Auto" && (
            <>
              <span className="text-xs text-muted-foreground/70">
                Model:
              </span>{" "}
            </>
          )}
          {modelDisplayName}
        </span>
      </DropdownMenuTrigger>

      <DropdownMenuContent className={MODEL_MENU_WIDTH_CLASS} align="start">
        <ManagedModelsSection
          managedModes={catalog.managedModes}
          selectedModel={selectedModel}
          onSelect={handleCloudModelSelect}
        />
        <ModelPickerMenu
          catalog={catalog}
          selection={selection}
          freeModelQuota={freeModelQuota}
          charehProEnabled={ischarehProEnabled(settings)}
          onCloudSelect={handleCloudModelSelect}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
