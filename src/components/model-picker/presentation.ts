import { cn } from "@/lib/utils";
import i18n from "@/i18n";
export const SCROLL_AREA_CLASS = "max-h-100 overflow-y-auto scrollbar-on-hover";

export const MODEL_MENU_WIDTH_CLASS = "w-[min(20rem,calc(100vw-1.5rem))]";

export const PILL_CLASS =
  "text-[10px] leading-none px-1.5 py-1 rounded-full font-medium";

export const PRO_PILL_CLASS = cn(
  PILL_CLASS,
  "bg-gradient-to-r from-indigo-600 via-indigo-500 to-indigo-600 bg-[length:200%_100%] animate-[shimmer_5s_ease-in-out_infinite] text-white",
);

export const NAVIGATION_SUBMENU_HOVER_PROPS = {
  openOnHover: true,
  delay: 120,
  closeDelay: 100,
} as const;

export const getLocalizedModelDisplayName = (displayName: string) => {
  if (i18n.language !== "fa") return displayName;
  if (displayName === "Basic Agent") return "عامل پایه";
  if (displayName === "local-agent - Free (OpenRouter) - Pro") {
    return "عامل محلی - رایگان (OpenRouter) - حرفه‌ای";
  }
  return displayName;
};

export const formatModelCount = (count: number) => `${count} مدل`;

export const isEffortChevronTarget = (target: EventTarget) =>
  (target as HTMLElement).closest("[data-effort-chevron]") !== null;
