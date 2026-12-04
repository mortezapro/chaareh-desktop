import { Palette, FileText, BookOpen, Image } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";

export type FilterType = "all" | "themes" | "prompts" | "media";

const FILTER_OPTIONS: {
  key: FilterType;
  labelKey:
    | "sidebar.all"
    | "sidebar.themes"
    | "sidebar.prompts"
    | "sidebar.media";
  icon: typeof BookOpen;
}[] = [
  { key: "all", labelKey: "sidebar.all", icon: BookOpen },
  { key: "themes", labelKey: "sidebar.themes", icon: Palette },
  { key: "prompts", labelKey: "sidebar.prompts", icon: FileText },
  { key: "media", labelKey: "sidebar.media", icon: Image },
];

export function LibraryFilterTabs({
  active,
  onChange,
}: {
  active: FilterType;
  onChange: (f: FilterType) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div
      className="flex gap-2 mb-6"
      role="group"
      aria-label={t("sidebar.library")}
    >
      {FILTER_OPTIONS.map((opt) => (
        <button
          key={opt.key}
          type="button"
          aria-pressed={active === opt.key}
          onClick={() => onChange(opt.key)}
          className={cn(
            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors",
            active === opt.key
              ? "bg-primary text-primary-foreground"
              : "bg-secondary text-secondary-foreground hover:bg-secondary/80",
          )}
        >
          <opt.icon className="h-3.5 w-3.5" />
          {t(opt.labelKey)}
        </button>
      ))}
    </div>
  );
}
