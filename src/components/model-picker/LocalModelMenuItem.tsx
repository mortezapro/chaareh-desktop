import { ModelEffortMenu } from "./ModelEffortMenu";
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  createModelSelection,
  formatCompactEffortLevel,
  formatEffortLevel,
  getEffortSettings,
  getModelPreferenceKey,
} from "@/lib/modelEffort";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ModelMenuSelection } from "./types";
import { isEffortChevronTarget } from "./presentation";
import type { LocalModel } from "@/ipc/types";
import { ProviderIcon } from "@/components/ProviderIcon";

export function LocalModelMenuItem({
  providerId,
  model,
  selection,
}: {
  providerId: "ollama" | "lmstudio";
  model: LocalModel;
  selection: ModelMenuSelection;
}) {
  const {
    settings,
    selectedModel,
    selectedEffortLevel,
    onModelSelect,
    onClose,
  } = selection;
  const modelRef = { name: model.modelName, provider: providerId };
  const isSelected =
    selectedModel.provider === providerId &&
    selectedModel.name === model.modelName;
  const effortSettings = getEffortSettings(undefined, providerId);
  const currentEffort = isSelected
    ? selectedEffortLevel
    : createModelSelection({
        model: modelRef,
        preferredEffortLevel:
          settings.modelEffortPreferences?.[getModelPreferenceKey(modelRef)],
      }).effortLevel;
  const effortLabel = formatEffortLevel(currentEffort);
  const compactEffortLabel = formatCompactEffortLevel(currentEffort);
  const selectLocalModel = (effortLevel?: string) => {
    void onModelSelect({
      model: modelRef,
      effortLevel,
      rememberEffort: effortLevel !== undefined,
    });
    onClose();
  };

  return (
    <DropdownMenuSub key={`${providerId}-${model.modelName}`}>
      <DropdownMenuSubTrigger
        hideChevron
        aria-label={`${model.displayName}. میزان تلاش: ${effortLabel}. برای انتخاب، کلید ورود و برای تنظیم میزان تلاش، کلید جهت راست را فشار دهید.`}
        className={cn(
          "relative py-1.5 w-full",
          isSelected &&
            "bg-primary/8 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary",
        )}
        onMouseDown={(event) => {
          if (!isEffortChevronTarget(event.target)) {
            event.preventBaseUIHandler();
          }
        }}
        onClick={(event) => {
          if (!isEffortChevronTarget(event.target)) {
            event.preventBaseUIHandler();
            selectLocalModel();
          }
        }}
      >
        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ProviderIcon providerId={providerId} />
            <div className="min-w-0 flex flex-col items-start">
              <span
                className="block max-w-full truncate text-[13px] leading-tight"
                title={model.displayName}
              >
                {model.displayName}
              </span>
              <span
                className="block max-w-full truncate text-xs text-muted-foreground"
                title={model.modelName}
              >
                {model.modelName}
              </span>
            </div>
          </div>
          <div className="flex min-w-fit items-center gap-1.5">
            {isSelected && (
              <CheckIcon className="size-3.5 shrink-0 text-primary" />
            )}
            <span
              data-effort-level
              className="text-xs text-muted-foreground"
              title={`سطح استدلال: ${effortLabel}`}
            >
              {compactEffortLabel}
            </span>
            <span
              data-effort-chevron
              className="-mr-1 flex size-6 items-center justify-center rounded-sm hover:bg-muted"
              aria-hidden="true"
            >
              <ChevronRightIcon className="size-4" />
            </span>
          </div>
        </div>
      </DropdownMenuSubTrigger>
      <ModelEffortMenu
        levels={effortSettings.possibleEffortLevels}
        currentEffort={currentEffort}
        defaultEffort={effortSettings.defaultEffortLevel}
        onSelect={selectLocalModel}
      />
    </DropdownMenuSub>
  );
}
