import { useQueryClient } from "@tanstack/react-query";
import { usePostHog } from "posthog-js/react";
import { queryKeys } from "@/lib/queryKeys";
import type { ChatMode, LargeLanguageModel, UserSettings } from "@/lib/schemas";
import { planModelSelection, type ModelSelectParams } from "./selection";
import type { useChatMode } from "@/hooks/useChatMode";

export function useModelPickerSelection({
  settings,
  selectedMode,
  chatId,
  chatLoading,
  establishedChat,
  recentModels,
  setChatSelection,
  updateSettings,
}: {
  settings: UserSettings | null;
  selectedMode: ChatMode;
  chatId: number | undefined;
  chatLoading: boolean;
  establishedChat: boolean;
  recentModels: LargeLanguageModel[];
  setChatSelection: ReturnType<typeof useChatMode>["setChatSelection"];
  updateSettings: (patch: Partial<UserSettings>) => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const posthog = usePostHog();
  return async (params: ModelSelectParams) => {
    if (!settings || (chatId != null && chatLoading)) return;
    const plan = planModelSelection({
      ...params,
      settings,
      selectedMode,
      establishedChat: establishedChat && Boolean(chatId),
      recentModels,
    });
    posthog.capture("model-picker:select", {
      provider: params.model.provider,
      model: params.model.name,
      effortLevel: plan.modelSelection.effortLevel,
    });
    if (plan.chatUpdate) await setChatSelection(plan.chatUpdate);
    if (plan.settingsUpdate) await updateSettings(plan.settingsUpdate);
    // Different models have different context windows.
    void queryClient.invalidateQueries({ queryKey: queryKeys.tokenCount.all });
  };
}
