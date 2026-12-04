import {
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import type { ReactNode } from "react";
import type { LanguageModel, LanguageModelProvider } from "@/ipc/types";
import { cn } from "@/lib/utils";
import {
  PILL_CLASS,
  PRO_PILL_CLASS,
  NAVIGATION_SUBMENU_HOVER_PROPS,
  MODEL_MENU_WIDTH_CLASS,
  SCROLL_AREA_CLASS,
  formatModelCount,
} from "./presentation";
export function ProviderModelSubmenu({
  providerId,
  provider,
  models,
  children,
  charehProEnabled,
}: {
  providerId: string;
  provider: LanguageModelProvider | undefined;
  models: LanguageModel[];
  children: ReactNode;
  charehProEnabled: boolean;
}) {
  const providerDisplayName = provider?.name ?? providerId;
  const providerState =
    provider?.type === "custom"
      ? "ارائه‌دهندهٔ سفارشی"
      : provider?.type === "cloud" && !provider.secondary && charehProEnabled
        ? "حرفه‌ای"
        : null;

  return (
    <DropdownMenuSub key={providerId}>
      <DropdownMenuSubTrigger
        className="w-full font-normal"
        data-provider-id={providerId}
        aria-label={[
          providerDisplayName,
          providerState,
          formatModelCount(models.length),
          "زیرمنو را باز می‌کند",
        ]
          .filter(Boolean)
          .join(". ")}
        {...NAVIGATION_SUBMENU_HOVER_PROPS}
      >
        <div className="flex flex-col items-start w-full">
          <div className="flex items-center gap-2">
            <span>{providerDisplayName}</span>
            {provider?.type === "cloud" &&
              !provider?.secondary &&
              charehProEnabled && (
                <span className={PRO_PILL_CLASS}>حرفه‌ای</span>
              )}
            {provider?.type === "custom" && (
              <span
                className={cn(
                  PILL_CLASS,
                  "bg-amber-500 text-black dark:text-white",
                )}
              >
                سفارشی
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            {formatModelCount(models.length)}
          </span>
        </div>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className={cn(MODEL_MENU_WIDTH_CLASS, SCROLL_AREA_CLASS)}
        data-testid={`other-provider-models-${providerId}`}
      >
        <DropdownMenuLabel>{providerDisplayName + " Models"}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {children}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
