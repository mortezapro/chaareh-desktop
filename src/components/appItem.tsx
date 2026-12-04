import {
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  MoreHorizontal,
  Pencil,
  Settings,
  Star,
  Trash2,
} from "lucide-react";
import { SidebarMenuItem } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import type { ListedApp } from "@/ipc/types/app";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import { useAddAppToFavorite } from "@/hooks/useAddAppToFavorite";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ipc } from "@/ipc/types";
import { useTranslation } from "react-i18next";
import { showError } from "@/lib/toast";
import { formatRelativeTime } from "@/i18n/format";

export type ProjectAction = "rename" | "collection" | "copy" | "delete";

type AppItemProps = {
  onAction: (app: ListedApp, action: ProjectAction) => void;
  app: ListedApp;
  handleAppClick: (id: number) => void;
  selectedAppId: number | null;
  enableMultiWindow: boolean;
};

export function AppItem({
  app,
  handleAppClick,
  selectedAppId,
  enableMultiWindow,
  onAction,
}: AppItemProps) {
  const { t, i18n } = useTranslation("home");
  const { t: tCommon } = useTranslation("common");
  const { toggleFavorite, isLoading } = useAddAppToFavorite();
  const isRtl = i18n.resolvedLanguage === "fa" || i18n.language === "fa";
  const renderActions = (context: boolean) => {
    const Item = context ? ContextMenuItem : DropdownMenuItem;
    const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
    return (
      <>
        <Item disabled={isLoading} onClick={() => toggleFavorite(app.id)}>
          <Star
            size={14}
            className={app.isFavorite ? "fill-current" : undefined}
            aria-hidden="true"
          />
          {tCommon(
            app.isFavorite ? "sidebar.removeFavorite" : "sidebar.addFavorite",
          )}
        </Item>
        {enableMultiWindow && (
          <Item
            onClick={() =>
              void ipc.windowInfrastructure
                .openEntityInNewWindow({ kind: "app", id: app.id })
                .catch(showError)
            }
          >
            <ExternalLink size={14} aria-hidden="true" />
            {t("openInNewWindow")}
          </Item>
        )}
        <Separator />
        <Item onClick={() => onAction(app, "rename")}>
          <Pencil aria-hidden="true" />
          {tCommon("sidebar.renameProject")}
        </Item>
        <Item onClick={() => onAction(app, "collection")}>
          <Folder aria-hidden="true" />
          {tCommon("sidebar.moveToCollection")}
        </Item>
        <Item
          onClick={() =>
            void (async () => {
              const path =
                app.resolvedPath || (await ipc.app.getApp(app.id)).resolvedPath;
              if (!path)
                throw new Error(tCommon("sidebar.projectFolderUnavailable"));
              await ipc.system.showItemInFolder(path);
            })().catch(showError)
          }
        >
          <FolderOpen aria-hidden="true" />
          {tCommon("sidebar.showProjectFolder")}
        </Item>
        <Item onClick={() => handleAppClick(app.id)}>
          <Settings aria-hidden="true" />
          {tCommon("sidebar.projectSettings")}
        </Item>
        <Separator />
        <Item onClick={() => onAction(app, "copy")}>
          <Copy aria-hidden="true" />
          {tCommon("sidebar.duplicateProject")}
        </Item>
        <Item variant="destructive" onClick={() => onAction(app, "delete")}>
          <Trash2 aria-hidden="true" />
          {tCommon("sidebar.deleteProject")}
        </Item>
      </>
    );
  };
  const appButton = (
    <div
      className="desktop-project-item relative flex w-full min-w-0 items-center"
      title={app.name}
    >
      <Button
        variant="ghost"
        aria-current={selectedAppId === app.id ? "page" : undefined}
        onClick={() => handleAppClick(app.id)}
        className={`desktop-project-row pe-9 flex w-full justify-start gap-2 text-start hover:bg-sidebar-accent/80 ${
          selectedAppId === app.id
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : ""
        }`}
        data-testid={`app-list-item-${app.name}`}
      >
        <Folder size={16} className="shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <div className="flex w-full items-center gap-1">
            <span className="truncate">{app.name}</span>
            {app.isFavorite && (
              <Star
                size={12}
                className="fill-current text-primary flex-shrink-0"
              />
            )}
          </div>
          <span className="sr-only">
            {formatRelativeTime(new Date(app.createdAt), i18n.language)}
          </span>
        </div>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={tCommon("sidebar.projectOptions", { name: app.name })}
          title={tCommon("sidebar.projectOptions", { name: app.name })}
          className="absolute end-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={isRtl ? "left" : "right"}
          align="start"
          dir={isRtl ? "rtl" : "ltr"}
        >
          {renderActions(false)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <SidebarMenuItem className="mb-1 relative ">
      <ContextMenu>
        <ContextMenuTrigger>{appButton}</ContextMenuTrigger>
        <ContextMenuContent dir={isRtl ? "rtl" : "ltr"}>
          {renderActions(true)}
        </ContextMenuContent>
      </ContextMenu>
    </SidebarMenuItem>
  );
}
