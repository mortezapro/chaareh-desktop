import {
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { PinIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import i18n from "@/i18n";
import {
  MANAGED_PROVIDER_ID,
  MANAGED_FAST_MODEL_ID,
  MANAGED_ADVANCED_MODEL_ID,
} from "@/shared/managed_models";
import type { LanguageModel } from "@/ipc/types";
import type { LargeLanguageModel } from "@/lib/schemas";
export function ManagedModelsSection({
  managedModes,
  selectedModel,
  onSelect,
}: {
  managedModes: LanguageModel[];
  selectedModel: LargeLanguageModel;
  onSelect: (provider: string, model: LanguageModel) => void;
}) {
  return (
    <>
      {managedModes.length > 0 ? (
        <>
          <DropdownMenuLabel className="flex items-center gap-2">
            <PinIcon className="size-3.5" />
            {i18n.t("charehProModes.title")}
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            aria-label={i18n.t("charehProModes.title")}
            value={
              selectedModel.provider === MANAGED_PROVIDER_ID
                ? selectedModel.name
                : ""
            }
            onValueChange={(value) => {
              const model = managedModes.find(
                (candidate) => candidate.apiName === value,
              );
              if (model) onSelect(MANAGED_PROVIDER_ID, model);
            }}
          >
            {[MANAGED_FAST_MODEL_ID, MANAGED_ADVANCED_MODEL_ID].map((id) => {
              if (!managedModes.some((model) => model.apiName === id))
                return null;
              const fast = id === MANAGED_FAST_MODEL_ID;
              return (
                <DropdownMenuRadioItem
                  key={id}
                  value={id}
                  className={cn(
                    "items-start rounded-lg py-2.5",
                    selectedModel.provider === MANAGED_PROVIDER_ID &&
                      selectedModel.name === id &&
                      "bg-primary/5",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center gap-2 font-medium">
                      {i18n.t(
                        fast
                          ? "charehProModes.fastName"
                          : "charehProModes.advancedName",
                      )}
                      {fast && (
                        <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-normal text-primary">
                          {i18n.t("charehProModes.valueBadge")}
                        </span>
                      )}
                    </span>
                    <span className="whitespace-normal text-xs font-normal leading-relaxed text-muted-foreground">
                      {i18n.t(
                        fast
                          ? "charehProModes.fastDescription"
                          : "charehProModes.advancedDescription",
                      )}
                    </span>
                  </span>
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
          <p className="px-2 pb-2 pt-1 text-[11px] leading-relaxed text-muted-foreground">
            {i18n.t("charehProModes.nextRequest")}
          </p>
          <DropdownMenuSeparator />
        </>
      ) : null}
    </>
  );
}
