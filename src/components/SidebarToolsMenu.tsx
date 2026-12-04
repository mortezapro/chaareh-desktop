import { BookOpen, Puzzle, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { isSidebarItemActive } from "./app-sidebar-state";

const tools = [
  {
    title: "Library",
    label: "sidebar.resources",
    to: "/library",
    icon: BookOpen,
  },
  { title: "Plugins", label: "sidebar.plugins", to: "/plugins", icon: Puzzle },
] as const;

export function SidebarToolsMenu({
  pathname,
  isRtl,
  onNavigate,
}: {
  pathname: string;
  isRtl: boolean;
  onNavigate: (to: (typeof tools)[number]["to"]) => void;
}) {
  const { t } = useTranslation("common");
  const active = tools.some(
    ({ title }) =>
      isSidebarItemActive({ title, pathname }) ||
      (title === "Library" && pathname.startsWith("/templates")),
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("sidebar.tools")}
        title={t("sidebar.tools")}
        className={cn(
          "group/rail-button relative flex size-9 cursor-pointer items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          active && "desktop-rail-active",
        )}
      >
        <Wrench className="size-5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={isRtl ? "left" : "right"}
        align="start"
        sideOffset={12}
        dir={isRtl ? "rtl" : "ltr"}
      >
        {tools.map(({ title, label, to, icon: Icon }) => (
          <DropdownMenuItem
            key={title}
            aria-current={
              isSidebarItemActive({ title, pathname }) ||
              (title === "Library" && pathname.startsWith("/templates"))
                ? "page"
                : undefined
            }
            onClick={() => onNavigate(to)}
            className="gap-2 py-2"
          >
            <Icon aria-hidden="true" />
            {t(label)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
