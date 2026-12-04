import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { Link, useRouterState } from "@tanstack/react-router";
import { LayoutTemplate } from "lucide-react";
import { useTranslation } from "react-i18next";

export function TemplatesList({ show }: { show: boolean }) {
  const { t } = useTranslation("common");
  const pathname = useRouterState().location.pathname;

  if (!show) return null;

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 p-4">
        <h2 className="text-lg font-semibold tracking-tight">
          {t("sidebar.templates")}
        </h2>
      </div>
      <ScrollArea className="grow">
        <div className="p-4 pt-0">
          <Link
            to="/templates"
            className={cn(
              "flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors",
              pathname.startsWith("/templates")
                ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                : "hover:bg-sidebar-accent",
            )}
          >
            <LayoutTemplate className="size-4" />
            {t("sidebar.templates")}
          </Link>
        </div>
      </ScrollArea>
    </div>
  );
}
