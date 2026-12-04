import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  createModelSelection,
  formatCompactEffortLevel,
  getModelPreferenceKey,
} from "@/lib/modelEffort";
import { isSameModel } from "@/lib/recentModels";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ModelMenuSelection } from "./types";
import { isEffortChevronTarget } from "./presentation";
import { ModelEffortMenu } from "./ModelEffortMenu";
import type { LanguageModel } from "@/ipc/types";
import type { LargeLanguageModel } from "@/lib/schemas";

interface SubscriptionModel {
  id: string;
  displayName: string;
  reasoningEfforts: string[];
  defaultReasoningEffort?: string | null;
}
type Props = { model: SubscriptionModel; selection: ModelMenuSelection };
export function CodexModelMenuItem(props: Props) {
  return (
    <SubscriptionModelMenuItem {...props} providerId="codex-subscription" />
  );
}
export function ClaudeModelMenuItem(props: Props) {
  return (
    <SubscriptionModelMenuItem {...props} providerId="claude-subscription" />
  );
}

function SubscriptionModelMenuItem({
  model,
  selection,
  providerId,
}: Props & { providerId: "codex-subscription" | "claude-subscription" }) {
  const {
    settings,
    normalizedSelectedModel,
    selectedEffortLevel,
    onModelSelect,
    onClose,
  } = selection;
  const modelRef: LargeLanguageModel = { provider: providerId, name: model.id };
  // Codex may omit effort metadata; Claude supplies its own supported levels.
  const effortLevels =
    providerId === "codex-subscription" && model.reasoningEfforts.length === 0
      ? [model.defaultReasoningEffort ?? "medium"]
      : model.reasoningEfforts;
  const defaultEffort =
    providerId === "codex-subscription"
      ? model.defaultReasoningEffort &&
        effortLevels.includes(model.defaultReasoningEffort)
        ? model.defaultReasoningEffort
        : effortLevels[0]
      : (model.defaultReasoningEffort ?? "medium");
  const catalogModel: LanguageModel = {
    apiName: model.id,
    displayName: model.displayName,
    type: "cloud",
    effortSettings: {
      defaultEffortLevel: defaultEffort,
      possibleEffortLevels: effortLevels,
    },
  };
  const selected = isSameModel(normalizedSelectedModel, modelRef);
  const currentEffort = selected
    ? selectedEffortLevel
    : createModelSelection({
        model: modelRef,
        catalogModel,
        preferredEffortLevel:
          settings.modelEffortPreferences?.[getModelPreferenceKey(modelRef)],
      }).effortLevel;
  const select = (effortLevel?: string) => {
    void onModelSelect({
      model: modelRef,
      catalogModel,
      effortLevel,
      rememberEffort: effortLevel !== undefined,
    });
    onClose();
  };

  return (
    <DropdownMenuSub key={`${providerId}-${model.id}`}>
      <DropdownMenuSubTrigger
        hideChevron
        data-model-provider={providerId}
        data-model-name={model.id}
        className={cn(
          "relative py-1.5 w-full",
          selected &&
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
            select();
          }
        }}
      >
        <span className="min-w-0 flex-1 truncate text-[13px]">
          {model.displayName}
        </span>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {selected && <CheckIcon className="size-3.5 text-primary" />}
          {formatCompactEffortLevel(currentEffort)}
          <ChevronRightIcon className="size-4" data-effort-chevron />
        </span>
      </DropdownMenuSubTrigger>
      <ModelEffortMenu
        levels={effortLevels}
        currentEffort={currentEffort}
        defaultEffort={defaultEffort}
        onSelect={select}
      />
    </DropdownMenuSub>
  );
}
