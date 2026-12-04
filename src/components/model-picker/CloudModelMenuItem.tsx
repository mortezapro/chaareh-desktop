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
import { isSameModel } from "@/lib/recentModels";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ModelMenuSelection } from "./types";
import { ModelEffortMenu } from "./ModelEffortMenu";
import type { LanguageModel } from "@/ipc/types";
import { ProviderIcon } from "@/components/ProviderIcon";
import { PriceBadge } from "@/components/PriceBadge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { isFreeProLanguageModel } from "@/lib/freeProModel";
import type { useFreeModelQuota } from "@/hooks/useFreeModelQuota";
import {
  PILL_CLASS,
  getLocalizedModelDisplayName,
  isEffortChevronTarget,
} from "./presentation";
import { isFreeOpenRouterModelName } from "@/lib/modelAvailability";

export function CloudModelMenuItem({
  providerId,
  model,
  showPrice = true,
  selection,
  freeModelQuota,
  charehProEnabled,
  isProviderSetup,
  onSelect: handleCloudModelSelect,
}: {
  providerId: string;
  model: LanguageModel;
  showPrice?: boolean;
  selection: ModelMenuSelection;
  freeModelQuota: ReturnType<typeof useFreeModelQuota>;
  charehProEnabled: boolean;
  isProviderSetup: (id: string) => boolean;
  onSelect: (providerId: string, model: LanguageModel, effort?: string) => void;
}) {
  const { settings, normalizedSelectedModel, selectedEffortLevel } = selection;
  const modelRef = {
    name: model.apiName,
    provider: providerId,
    customModelId: model.type === "custom" ? model.id : undefined,
  };
  const localizedDisplayName = getLocalizedModelDisplayName(model.displayName);
  const isSelected = isSameModel(normalizedSelectedModel, modelRef);
  const modelKey = `${providerId}-${model.apiName}-${modelRef.customModelId ?? "catalog"}`;
  const isAutoProviderRow = providerId === "auto";
  const isFreeProRow = isFreeProLanguageModel(providerId, model.apiName);
  const isFreeProviderRow =
    providerId === "openrouter" && isFreeOpenRouterModelName(model.apiName);
  const isAutoOpenRouterFreeRow = isAutoProviderRow && model.apiName === "free";
  const shouldShowDataSharingDisclosure =
    isFreeProRow ||
    isFreeProviderRow ||
    isAutoOpenRouterFreeRow ||
    (isAutoProviderRow &&
      model.apiName === "auto" &&
      !charehProEnabled &&
      isProviderSetup("openrouter"));
  const freeProResetTimeLabel = freeModelQuota.resetTime
    ? new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date(freeModelQuota.resetTime))
    : null;
  const freeProQuotaLabel =
    freeModelQuota.isLoading && !freeModelQuota.quotaStatus
      ? "در حال بارگذاری"
      : freeModelQuota.error
        ? "Unavailable"
        : `${freeModelQuota.messagesRemaining}/${freeModelQuota.messagesLimit} باقی‌مانده`;
  const effortSettings = getEffortSettings(model);
  const currentEffort = isSelected
    ? selectedEffortLevel
    : createModelSelection({
        model: modelRef,
        catalogModel: model,
        preferredEffortLevel:
          settings.modelEffortPreferences?.[getModelPreferenceKey(modelRef)],
      }).effortLevel;
  const effortLabel = formatEffortLevel(currentEffort);
  const compactEffortLabel = formatCompactEffortLevel(currentEffort);
  const ariaLabel = [
    localizedDisplayName,
    showPrice && model.dollarSigns != null
      ? model.dollarSigns === 0
        ? "Free"
        : `هزینه: ${(model.dollarSigns / 2).toFixed(1)}`
      : null,
    model.tag && !isFreeProRow ? model.tag : null,
    isSelected ? "انتخاب‌شده" : null,
    isFreeProRow ? freeProQuotaLabel : null,
    shouldShowDataSharingDisclosure ? "اشتراک‌گذاری داده" : null,
    `میزان تلاش: ${effortLabel}`,
    "Press Enter to select; press Right Arrow to configure effort",
  ]
    .filter(Boolean)
    .join(". ");

  const rowContent = (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span className="min-w-0 flex items-center gap-2">
        {!isAutoProviderRow && (
          <ProviderIcon providerId={providerId} apiName={model.apiName} />
        )}
        <span className="min-w-0 flex flex-col items-start">
          <span
            title={model.description ? undefined : model.displayName}
            className={cn(
              "block max-w-full truncate text-[13px] leading-tight",
            )}
          >
            {localizedDisplayName}
          </span>
        </span>
      </span>
      <span className="flex min-w-fit items-center gap-1.5">
        {showPrice && <PriceBadge dollarSigns={model.dollarSigns} />}
        {model.tag && !isFreeProRow && (
          <span
            className={cn(
              PILL_CLASS,
              "bg-primary/10 text-primary",
              model.tagColor,
            )}
          >
            {model.tag}
          </span>
        )}
        {isFreeProRow && (
          <span
            className={cn(
              PILL_CLASS,
              freeModelQuota.isQuotaExceeded
                ? "bg-destructive/10 text-destructive"
                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
            )}
            title={
              freeProResetTimeLabel
                ? `بازنشانی در ${freeProResetTimeLabel}`
                : undefined
            }
          >
            {freeProQuotaLabel}
          </span>
        )}
        {shouldShowDataSharingDisclosure && (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  className={cn(
                    PILL_CLASS,
                    "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                  )}
                >
                  Data sharing
                </span>
              }
            />
            <TooltipContent side="right" align="start">
              Data may be shared with the AI provider and used for training
              models.
            </TooltipContent>
          </Tooltip>
        )}
        {
          <>
            <span
              data-effort-level
              className="text-xs text-muted-foreground"
              title={
                model.description ? undefined : `سطح استدلال: ${effortLabel}`
              }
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
          </>
        }
      </span>
    </div>
  );

  const commonProps = {
    "data-model-provider": providerId,
    "data-model-name": model.apiName,
    className: cn(
      "relative px-2 py-1.5",
      isFreeProRow &&
        freeModelQuota.isQuotaExceeded &&
        "opacity-60 cursor-default",
      isSelected &&
        "bg-primary/8 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary",
    ),
  };

  const item = (
    <DropdownMenuSubTrigger
      key={modelKey}
      {...commonProps}
      aria-label={`${ariaLabel}.`}
      disabled={isFreeProRow && freeModelQuota.isQuotaExceeded}
      hideChevron
      onMouseDown={(event) => {
        if (!isEffortChevronTarget(event.target)) {
          event.preventBaseUIHandler();
        }
      }}
      onClick={(event) => {
        if (!isEffortChevronTarget(event.target)) {
          event.preventBaseUIHandler();
          handleCloudModelSelect(providerId, model);
        }
      }}
    >
      {rowContent}
    </DropdownMenuSubTrigger>
  );

  const itemWithTooltip = model.description ? (
    <Tooltip key={modelKey}>
      <TooltipTrigger render={item} />
      <TooltipContent side="left" align="start">
        <span className="max-w-64">{model.description}</span>
      </TooltipContent>
    </Tooltip>
  ) : (
    item
  );

  return (
    <DropdownMenuSub key={modelKey}>
      {itemWithTooltip}
      <ModelEffortMenu
        levels={effortSettings.possibleEffortLevels}
        currentEffort={currentEffort}
        defaultEffort={effortSettings.defaultEffortLevel}
        onSelect={(level) => handleCloudModelSelect(providerId, model, level)}
      />
    </DropdownMenuSub>
  );
}
