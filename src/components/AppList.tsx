import { Folder, PlusCircle, Search, Star } from "lucide-react";
import { useAtomValue } from "jotai";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useLoadApps } from "@/hooks/useLoadApps";
import { useOpenApp } from "@/hooks/useOpenApp";
import { useAppCollections } from "@/hooks/useAppCollections";
import { useSettings } from "@/hooks/useSettings";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppSearchDialog } from "./AppSearchDialog";
import { ProjectActionDialog } from "./ProjectActionDialog";
import type { ProjectAction } from "./appItem";
import type { ListedApp } from "@/ipc/types/app";
import { AppItem } from "./appItem";
import { ImportAppDialog } from "./ImportAppDialog";
export function AppList({ show }: { show?: boolean }) {
  const [projectAction, setProjectAction] = useState<{
    app: ListedApp;
    action: ProjectAction;
  } | null>(null);
  const onProjectAction = (app: ListedApp, action: ProjectAction) =>
    setProjectAction({ app, action });
  const { t } = useTranslation("common");
  const selectedAppId = useAtomValue(selectedAppIdAtom);
  const openApp = useOpenApp();
  const { apps, loading, error } = useLoadApps();
  const { collections } = useAppCollections();
  const { settings } = useSettings();
  const enableMultiWindow = !!settings?.enableMultiWindow;
  // search dialog state
  const [isSearchDialogOpen, setIsSearchDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  const allApps = useMemo(
    () =>
      apps.map((a) => ({
        id: a.id,
        name: a.name,
        createdAt: a.createdAt,
        matchedChatTitle: null,
        matchedChatMessage: null,
      })),
    [apps],
  );

  const favoriteApps = useMemo(
    () => apps.filter((app) => app.isFavorite),
    [apps],
  );

  const visibleCollectionIds = useMemo(
    () => new Set(collections.map((c) => c.id)),
    [collections],
  );

  const nonFavoriteApps = useMemo(
    () =>
      apps.filter(
        (app) =>
          !app.isFavorite &&
          (app.collectionId == null ||
            !visibleCollectionIds.has(app.collectionId)),
      ),
    [apps, visibleCollectionIds],
  );

  const collectionMembers = useMemo(() => {
    const byId = new Map<number, typeof apps>();
    for (const app of apps) {
      if (app.collectionId == null) continue;
      if (!visibleCollectionIds.has(app.collectionId)) continue;
      const list = byId.get(app.collectionId) ?? [];
      list.push(app);
      byId.set(app.collectionId, list);
    }
    return byId;
  }, [apps, visibleCollectionIds]);

  if (!show) {
    return null;
  }

  const handleAppClick = (id: number) => {
    setIsSearchDialogOpen(false);
    openApp(id);
  };

  return (
    <>
      <SidebarGroup
        className="desktop-app-list"
        data-testid="app-list-container"
      >
        <SidebarGroupContent className="desktop-app-list-content">
          <div className="desktop-project-list">
            <div className="desktop-project-actions">
              <div className="desktop-project-create-row">
                <Button
                  onClick={() => setIsImportDialogOpen(true)}
                  variant="secondary"
                  className="desktop-project-create flex flex-1 items-center justify-start gap-2"
                >
                  <PlusCircle size={14} aria-hidden="true" />
                  <span>{t("sidebar.newApp")}</span>
                </Button>
                <Button
                  onClick={() => setIsSearchDialogOpen(!isSearchDialogOpen)}
                  variant="ghost"
                  className="desktop-project-search shrink-0"
                  title={t("sidebar.searchApps")}
                  aria-label={t("sidebar.searchApps")}
                  data-testid="search-apps-button"
                >
                  <Search size={16} />
                </Button>
              </div>
            </div>
            <div className="desktop-project-scroll scrollbar-on-hover">
              {loading ? (
                <div className="py-2 px-4 text-sm text-gray-500">
                  {t("sidebar.loadingApps")}
                </div>
              ) : error ? (
                <div className="py-2 px-4 text-sm text-red-500">
                  {t("sidebar.errorLoadingApps")}
                </div>
              ) : apps.length === 0 ? (
                <div className="py-2 px-4 text-sm text-gray-500">
                  {t("sidebar.noAppsFound")}
                </div>
              ) : (
                <SidebarMenu className="space-y-1" data-testid="app-list">
                  <div className="desktop-project-section-label">
                    <Star size={12} aria-hidden="true" />
                    {t("sidebar.favoriteApps")}
                  </div>
                  {favoriteApps.length === 0 ? (
                    <div className="desktop-project-empty">
                      <span>{t("sidebar.pinFavorite")}</span>
                    </div>
                  ) : (
                    favoriteApps.map((app) => (
                      <AppItem
                        onAction={onProjectAction}
                        key={app.id}
                        app={app}
                        handleAppClick={handleAppClick}
                        selectedAppId={selectedAppId}
                        enableMultiWindow={enableMultiWindow}
                      />
                    ))
                  )}
                  {collections.length > 0 && (
                    <div
                      data-testid="sidebar-collections-section"
                      className="mt-2"
                    >
                      <div className="desktop-project-section-label">
                        {t("sidebar.collections")}
                      </div>
                      <Accordion multiple className="px-1">
                        {collections.map((collection) => {
                          const members =
                            collectionMembers.get(collection.id) ?? [];
                          return (
                            <AccordionItem
                              key={collection.id}
                              value={`collection-${collection.id}`}
                              className="border-b-0"
                              data-testid={`sidebar-collection-${collection.id}`}
                            >
                              <AccordionTrigger className="py-2 px-2 hover:no-underline hover:bg-sidebar-accent/60 rounded-md">
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <Folder
                                    size={14}
                                    className="shrink-0 text-muted-foreground"
                                  />
                                  <span className="truncate text-sm">
                                    {collection.name}
                                  </span>
                                  <span className="ms-auto text-[10px] text-muted-foreground shrink-0">
                                    {members.length}
                                  </span>
                                </div>
                              </AccordionTrigger>
                              <AccordionContent className="pb-1 ps-3">
                                {members.length === 0 ? (
                                  <div className="px-3 py-2 text-xs text-muted-foreground italic">
                                    {t("sidebar.empty")}
                                  </div>
                                ) : (
                                  members.map((app) => (
                                    <AppItem
                                      onAction={onProjectAction}
                                      key={app.id}
                                      app={app}
                                      handleAppClick={handleAppClick}
                                      selectedAppId={selectedAppId}
                                      enableMultiWindow={enableMultiWindow}
                                    />
                                  ))
                                )}
                              </AccordionContent>
                            </AccordionItem>
                          );
                        })}
                      </Accordion>
                    </div>
                  )}
                  <div className="desktop-project-section-label">
                    {t("sidebar.otherApps")}
                  </div>
                  {nonFavoriteApps.map((app) => (
                    <AppItem
                      onAction={onProjectAction}
                      key={app.id}
                      app={app}
                      handleAppClick={handleAppClick}
                      selectedAppId={selectedAppId}
                      enableMultiWindow={enableMultiWindow}
                    />
                  ))}
                </SidebarMenu>
              )}
            </div>
          </div>
        </SidebarGroupContent>
      </SidebarGroup>
      {projectAction && (
        <ProjectActionDialog
          key={`${projectAction.app.id}-${projectAction.action}`}
          {...projectAction}
          onClose={() => setProjectAction(null)}
        />
      )}
      <AppSearchDialog
        open={isSearchDialogOpen}
        onOpenChange={setIsSearchDialogOpen}
        onSelectApp={handleAppClick}
        allApps={allApps}
      />
      <ImportAppDialog
        isOpen={isImportDialogOpen}
        onClose={() => setIsImportDialogOpen(false)}
      />
    </>
  );
}
