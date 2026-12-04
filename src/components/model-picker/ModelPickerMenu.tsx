import { Fragment } from "react";
import {
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import i18n from "@/i18n";
import type { LanguageModel, LocalModel } from "@/ipc/types";
import type { useFreeModelQuota } from "@/hooks/useFreeModelQuota";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_models";
import { CloudModelMenuItem } from "./CloudModelMenuItem";
import { LocalModelMenuItem } from "./LocalModelMenuItem";
import {
  CodexModelMenuItem,
  ClaudeModelMenuItem,
} from "./SubscriptionModelMenuItem";
import { ProviderModelSubmenu } from "./ProviderModelSubmenu";
import type { ModelMenuSelection } from "./types";
import type { ModelPickerCatalog } from "./useModelPickerCatalog";
import {
  MODEL_MENU_WIDTH_CLASS,
  SCROLL_AREA_CLASS,
  NAVIGATION_SUBMENU_HOVER_PROPS,
  formatModelCount,
} from "./presentation";

function LocalModelsSubmenu({
  providerId,
  models,
  selection,
}: {
  providerId: "ollama" | "lmstudio";
  models: LocalModel[];
  selection: ModelMenuSelection;
}) {
  const label = providerId === "ollama" ? "Ollama" : "LM Studio";
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        className="w-full font-normal"
        aria-label={`${label}. ${formatModelCount(models.length)}. زیرمنو را باز می‌کند`}
        {...NAVIGATION_SUBMENU_HOVER_PROPS}
      >
        <div className="flex flex-col items-start">
          <span>{label}</span>
          <span className="text-xs text-muted-foreground">
            {formatModelCount(models.length)}
          </span>
        </div>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className={cn(MODEL_MENU_WIDTH_CLASS, SCROLL_AREA_CLASS)}
      >
        <DropdownMenuLabel>مدل‌های {label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {models.map((model) => (
          <LocalModelMenuItem
            key={model.modelName}
            providerId={providerId}
            model={model}
            selection={selection}
          />
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function SubscriptionModelsSection({
  catalog,
  selection,
  inCatalog = false,
}: {
  catalog: ModelPickerCatalog;
  selection: ModelMenuSelection;
  inCatalog?: boolean;
}) {
  const Label = inCatalog ? "div" : DropdownMenuLabel;
  const labelClass =
    "text-[10px] uppercase tracking-wider text-muted-foreground";
  return (
    <>
      {catalog.codexAvailable && (
        <>
          <DropdownMenuSeparator />
          <Label
            className={cn(
              labelClass,
              inCatalog && "px-2 pt-1.5 pb-1 font-medium",
            )}
          >
            ChatGPT Plus / Codex
          </Label>
          {inCatalog && catalog.codexModelsLoading ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              در حال بارگذاری مدل‌های کدکس…
            </div>
          ) : (
            catalog.codexModels.map((model) => (
              <CodexModelMenuItem
                key={model.id}
                model={model}
                selection={selection}
              />
            ))
          )}
        </>
      )}
      {catalog.claudeAvailable && (
        <>
          <DropdownMenuSeparator />
          <Label
            className={cn(
              labelClass,
              inCatalog && "px-2 pt-1.5 pb-1 font-medium",
            )}
          >
            {i18n.t("settings:ai.claudeSubscription.modelGroup")}
          </Label>
          {catalog.claudeModels.map((model) => (
            <ClaudeModelMenuItem
              key={model.id}
              model={model}
              selection={selection}
            />
          ))}
        </>
      )}
    </>
  );
}

/** Menu composition receives prepared data and commands; it performs no IPC. */
export function ModelPickerMenu({
  catalog,
  selection,
  freeModelQuota,
  charehProEnabled,
  onCloudSelect,
}: {
  catalog: ModelPickerCatalog;
  selection: ModelMenuSelection;
  freeModelQuota: ReturnType<typeof useFreeModelQuota>;
  charehProEnabled: boolean;
  onCloudSelect: (
    provider: string,
    model: LanguageModel,
    effort?: string,
  ) => void;
}) {
  const cloudProps = {
    selection,
    freeModelQuota,
    charehProEnabled,
    isProviderSetup: catalog.isProviderSetup,
    onSelect: onCloudSelect,
  };
  return (
    <>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          className="w-full font-normal"
          {...NAVIGATION_SUBMENU_HOVER_PROPS}
        >
          <span>همهٔ مدل‌ها</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent
          className={cn(MODEL_MENU_WIDTH_CLASS, SCROLL_AREA_CLASS)}
          data-testid="more-models-submenu"
          data-catalog-loading={catalog.loading}
        >
          <DropdownMenuLabel>همهٔ مدل‌ها</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {catalog.loading ? (
            <div className="text-xs text-center py-2 text-muted-foreground">
              در حال بارگذاری مدل‌های ابری…
            </div>
          ) : !catalog.hasCloudCatalogEntries ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">
              {catalog.cloudCatalogError
                ? "بارگذاری مدل‌های ابری ناموفق بود"
                : "مدل ابری در دسترس نیست"}
            </div>
          ) : (
            catalog.cloudCatalogGroups.map(({ tier, entries }, index) => (
              <Fragment key={tier.label}>
                {index > 0 && <DropdownMenuSeparator />}
                <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1">
                  <span className="text-[10px] uppercase tracking-wider font-medium text-muted-foreground shrink-0">
                    {tier.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className="size-[3px] rounded-full bg-muted-foreground/50 shrink-0"
                  />
                  <span className="text-[11px] text-muted-foreground/85 truncate">
                    {tier.caption}
                  </span>
                </div>
                {entries.map(({ providerId, model }) => (
                  <CloudModelMenuItem
                    key={`${providerId}-${model.apiName}-${model.type === "custom" ? model.id : "catalog"}`}
                    providerId={providerId}
                    model={model}
                    {...cloudProps}
                  />
                ))}
              </Fragment>
            ))
          )}
          {(catalog.ollamaReady || catalog.lmStudioReady) && (
            <>
              <DropdownMenuSeparator />
              <div
                className="px-2 pt-1.5 pb-1 text-[10px] uppercase tracking-wider font-medium text-muted-foreground"
                data-testid="local-providers-section"
              >
                ارائه‌دهندگان محلی
              </div>
              {catalog.ollamaReady && (
                <LocalModelsSubmenu
                  providerId="ollama"
                  models={catalog.ollamaModels}
                  selection={selection}
                />
              )}
              {catalog.lmStudioReady && (
                <LocalModelsSubmenu
                  providerId="lmstudio"
                  models={catalog.lmStudioModels}
                  selection={selection}
                />
              )}
            </>
          )}
          {catalog.otherProviderEntries.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <div
                className="px-2 pt-1.5 pb-1 text-[10px] uppercase tracking-wider font-medium text-muted-foreground"
                data-testid="cloud-providers-section"
              >
                ارائه‌دهندگان ابری
              </div>
              {catalog.otherProviderEntries.map(([providerId, models]) => (
                <ProviderModelSubmenu
                  key={providerId}
                  providerId={providerId}
                  provider={catalog.providers?.find(
                    (provider) => provider.id === providerId,
                  )}
                  models={models}
                  charehProEnabled={charehProEnabled}
                >
                  {models.map((model) => (
                    <CloudModelMenuItem
                      key={`${model.apiName}-${model.type === "custom" ? model.id : "catalog"}`}
                      providerId={providerId}
                      model={model}
                      {...cloudProps}
                    />
                  ))}
                </ProviderModelSubmenu>
              ))}
            </>
          )}
          <SubscriptionModelsSection
            catalog={catalog}
            selection={selection}
            inCatalog
          />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSeparator />
      {catalog.loading ? (
        <div className="text-xs text-center py-2 text-muted-foreground">
          در حال بارگذاری مدل‌ها…
        </div>
      ) : (
        <>
          <SubscriptionModelsSection catalog={catalog} selection={selection} />
          {Boolean(catalog.cloudCatalogError) && (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">
              Couldn’t load cloud models
            </div>
          )}
          {catalog.recentModelEntries.length > 0 && (
            <>
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Recent
              </DropdownMenuLabel>
              {catalog.recentModelEntries.map((entry) =>
                entry.type === "cloud" &&
                entry.providerId === MANAGED_PROVIDER_ID ? null : entry.type ===
                  "cloud" ? (
                  <CloudModelMenuItem
                    key={`${entry.providerId}-${entry.model.apiName}-${entry.model.type === "custom" ? entry.model.id : "catalog"}`}
                    providerId={entry.providerId}
                    model={entry.model}
                    {...cloudProps}
                  />
                ) : (
                  <LocalModelMenuItem
                    key={`${entry.providerId}-${entry.model.modelName}`}
                    providerId={entry.providerId}
                    model={entry.model}
                    selection={selection}
                  />
                ),
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
