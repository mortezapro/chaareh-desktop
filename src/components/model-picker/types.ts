import type { LargeLanguageModel, UserSettings } from "@/lib/schemas";
import type { ModelSelectParams } from "./selection";

export interface ModelMenuSelection {
  settings: Pick<UserSettings, "modelEffortPreferences">;
  selectedModel: LargeLanguageModel;
  normalizedSelectedModel: LargeLanguageModel;
  selectedEffortLevel: string;
  onModelSelect: (params: ModelSelectParams) => unknown;
  onClose: () => void;
}
