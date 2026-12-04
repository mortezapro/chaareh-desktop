import {
  type LucideIcon,
  Folder,
  Settings,
  HelpCircle,
  CodeXml,
} from "lucide-react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useSidebar } from "@/components/ui/sidebar"; // import useSidebar hook
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "framer-motion";
import { useAtomValue, useSetAtom } from "jotai";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { ChatList } from "./ChatList";
import { AppList } from "./AppList";
import { HelpDialog } from "./HelpDialog";
import { helpDialogAtom } from "@/atoms/helpDialogAtom";
import { PluginsList } from "./PluginsList";
import { SidebarToolsMenu } from "./SidebarToolsMenu";
import { SettingsList } from "./SettingsList";
import { CharehAccountMenu } from "./CharehAccountMenu";
import { accountSections } from "./account-sections";
import {
  type AppSidebarItemTitle,
  getSelectedSidebarPanel,
  isSidebarItemActive,
  shouldShowSelectedAppChatList,
} from "./app-sidebar-state";

// Menu items.
const items = [
  {
    title: "Apps",
    to: "/",
    icon: Folder,
  },
] satisfies Array<{
  title: AppSidebarItemTitle;
  to: string;
  icon: ComponentType<{ className?: string }>;
}>;

type AppSidebarItemTo = (typeof items)[number]["to"];

function AppSidebarRailButton({
  icon: Icon,
  label,
  isExpanded,
  isActive = false,
  to,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  isExpanded: boolean;
  isActive?: boolean;
  to?: AppSidebarItemTo;
  onClick?: () => void;
}) {
  const className = cn(
    "group/rail-button relative mb-1 flex h-10 cursor-pointer items-center justify-center rounded-xl outline-none transition-[width,background-color] duration-200 ease-linear focus-visible:ring-2 focus-visible:ring-sidebar-ring",
    isExpanded ? "w-14" : "w-10",
    isActive
      ? "desktop-rail-active text-primary"
      : "hover:bg-sidebar-accent active:bg-sidebar-accent",
  );
  const content = (
    <>
      <span
        className={cn(
          "absolute left-1/2 -translate-x-1/2 -translate-y-1/2 transition-[top] duration-200 ease-linear",
          isExpanded ? "top-[42%]" : "top-1/2",
        )}
      >
        <Icon className="size-5" />
      </span>
      <span
        className={cn(
          "pointer-events-none absolute bottom-0.5 left-1/2 max-w-[calc(100%-0.5rem)] -translate-x-1/2 truncate text-[10px] leading-3 transition-[opacity,transform] duration-200 ease-linear",
          isExpanded ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
          isActive
            ? "font-medium text-primary-foreground"
            : "text-sidebar-foreground/80",
        )}
      >
        {label}
      </span>
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        aria-label={label}
        title={label}
        aria-current={isActive ? "page" : undefined}
        className={className}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={className}
      onClick={onClick}
    >
      {content}
    </button>
  );
}

export function AppSidebar() {
  const { i18n, t } = useTranslation("common");
  const { state } = useSidebar(); // retrieve current sidebar state
  const setHelpDialog = useSetAtom(helpDialogAtom);
  const selectedAppId = useAtomValue(selectedAppIdAtom);
  const setSelectedAppId = useSetAtom(selectedAppIdAtom);
  const setSelectedChatId = useSetAtom(selectedChatIdAtom);
  const navigate = useNavigate();
  const isRtl = i18n.resolvedLanguage === "fa" || i18n.language === "fa";

  const routerState = useRouterState();
  const selectedItem = getSelectedSidebarPanel({
    sidebarState: state,
    pathname: routerState.location.pathname,
  });
  const showSelectedAppChats = shouldShowSelectedAppChatList({
    selectedPanel: selectedItem,
    selectedAppId,
    pathname: routerState.location.pathname,
  });
  const isResourcesPage =
    routerState.location.pathname.startsWith("/library") ||
    routerState.location.pathname.startsWith("/templates");
  const isAccountPage = routerState.location.pathname.startsWith("/account/");

  const handleViewAllApps = () => {
    setSelectedAppId(null);
    setSelectedChatId(null);
    navigate({ to: "/" });
  };

  return (
    <Sidebar
      side={isRtl ? "right" : "left"}
      collapsible="icon"
      className={cn(
        "desktop-sidebar border-e border-sidebar-border bg-sidebar",
        isResourcesPage && "desktop-sidebar-resources",
      )}
    >
      <SidebarContent className="overflow-hidden">
        <div className="desktop-sidebar-layout">
          {/* Compact primary navigation: building stays one click away. */}
          <div className="desktop-sidebar-rail">
            <Link
              to="/"
              className="desktop-rail-brand"
              aria-label={t("sidebar.apps")}
            >
              <CodeXml size={22} />
            </Link>
            <AppIcons isExpanded={state === "expanded"} />
          </div>
          <div
            hidden={state !== "expanded" || isResourcesPage}
            className="desktop-sidebar-panel"
          >
            <h2 className="desktop-sidebar-heading">
              {isAccountPage
                ? "حساب کاربری"
                : showSelectedAppChats
                  ? isRtl
                    ? "گفت‌وگوها"
                    : "Chats"
                  : t(
                      (
                        {
                          Apps: "sidebar.apps",
                          Library: "sidebar.resources",
                          Templates: "sidebar.resources",
                          Plugins: "sidebar.plugins",
                          Settings: "sidebar.settings",
                        } as const
                      )[selectedItem ?? "Apps"],
                    )}
            </h2>
            <div className="desktop-sidebar-panel-body">
              {isAccountPage && (
                <nav aria-label="حساب کاربری" className="space-y-1" dir="rtl">
                  {accountSections.map(({ id, title, icon: Icon }) => (
                    <Link
                      key={id}
                      to="/account/$section"
                      params={{ section: id }}
                      aria-current={
                        routerState.location.pathname === `/account/${id}`
                          ? "page"
                          : undefined
                      }
                      className="desktop-project-row flex items-center gap-2"
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span>{title}</span>
                    </Link>
                  ))}
                </nav>
              )}
              <AnimatePresence initial={false}>
                {selectedItem === "Apps" && !showSelectedAppChats && (
                  <motion.div
                    key="apps"
                    className="absolute inset-0"
                    initial={{ x: "-100%" }}
                    animate={{ x: 0 }}
                    exit={{ x: "-100%" }}
                    transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  >
                    <AppList show />
                  </motion.div>
                )}
                {showSelectedAppChats && (
                  <motion.div
                    key="chats"
                    className="absolute inset-0"
                    initial={{ x: "100%" }}
                    animate={{ x: 0 }}
                    exit={{ x: "100%" }}
                    transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  >
                    <ChatList
                      show
                      showViewAllAppsButton
                      onViewAllApps={handleViewAllApps}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
              <PluginsList show={selectedItem === "Plugins"} />
              {selectedItem === "Settings" && (
                <motion.div
                  key="settings"
                  className="absolute inset-0"
                  initial={{ x: "100%" }}
                  animate={{ x: 0 }}
                  exit={{ x: "100%" }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                >
                  <SettingsList />
                </motion.div>
              )}
            </div>
          </div>
        </div>
      </SidebarContent>

      <SidebarFooter className="px-1 items-start">
        <SidebarTrigger
          label={t("sidebar.toggleMenu")}
          tooltipSide={isRtl ? "left" : "right"}
          className="size-9"
        />
        <SidebarMenu>
          <SidebarMenuItem>
            <AppSidebarRailButton
              icon={Settings}
              label={t("sidebar.settings")}
              isExpanded={state === "expanded"}
              isActive={isSidebarItemActive({
                title: "Settings",
                pathname: routerState.location.pathname,
              })}
              onClick={() => navigate({ to: "/settings" })}
            />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <AppSidebarRailButton
              icon={HelpCircle}
              label={t("sidebar.help")}
              isExpanded={state === "expanded"}
              onClick={() => setHelpDialog({ open: true })}
            />
            <HelpDialog />
          </SidebarMenuItem>
        </SidebarMenu>
        <CharehAccountMenu side={isRtl ? "left" : "right"} />
      </SidebarFooter>
    </Sidebar>
  );
}

function AppIcons({ isExpanded }: { isExpanded: boolean }) {
  const { t, i18n } = useTranslation("common");
  const navigate = useNavigate();
  const routerState = useRouterState();
  const pathname = routerState.location.pathname;

  return (
    <SidebarGroup className="p-0 py-2">
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const isActive = isSidebarItemActive({
              title: item.title,
              pathname,
            });

            return (
              <SidebarMenuItem key={item.title}>
                <AppSidebarRailButton
                  icon={item.icon}
                  label={t(
                    `sidebar.${item.title.toLowerCase()}` as
                      | "sidebar.apps"
                      | "sidebar.library"
                      | "sidebar.templates"
                      | "sidebar.plugins",
                  )}
                  to={item.to}
                  isActive={isActive}
                  isExpanded={isExpanded}
                />
              </SidebarMenuItem>
            );
          })}
          <SidebarMenuItem>
            <SidebarToolsMenu
              pathname={pathname}
              isRtl={i18n.resolvedLanguage === "fa" || i18n.language === "fa"}
              onNavigate={(to) => void navigate({ to })}
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
