import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  CheckSquare,
  FolderPlus,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useAtom } from "jotai";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useLoadApps } from "@/hooks/useLoadApps";
import { useOpenApp } from "@/hooks/useOpenApp";
import { AppShowcaseCard } from "@/components/AppShowcaseCard";
import { useAppThumbnails } from "@/hooks/useAppThumbnails";
import { sortAppsForShowcase } from "@/lib/sortApps";
import { ipc } from "@/ipc/types";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import { showError } from "@/lib/toast";
import { AppsViewTabs, type AppsView } from "@/components/AppsViewTabs";
import {
  useAppCollections,
  type AppCollection,
} from "@/hooks/useAppCollections";
import { CollectionFolderCard } from "@/components/CollectionFolderCard";
import { CollectionDetailView } from "@/components/CollectionDetailView";
import { AddOrEditCollectionDialog } from "@/components/AddOrEditCollectionDialog";
import { AssignAppsToCollectionDialog } from "@/components/AssignAppsToCollectionDialog";
import { DeleteCollectionDialog } from "@/components/DeleteCollectionDialog";
import { useTranslation } from "react-i18next";
import { ImportAppDialog } from "@/components/ImportAppDialog";

export default function AppsPage() {
  const { t } = useTranslation("home");
  const navigate = useNavigate();
  const { create } = useSearch({ from: "/apps" });
  const { apps, loading, refreshApps } = useLoadApps();
  const { collections, isLoading: collectionsLoading } = useAppCollections();
  const openApp = useOpenApp();
  const [searchQuery, setSearchQuery] = useState("");
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedAppIds, setSelectedAppIds] = useState<Set<number>>(new Set());
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [isAssignCollectionDialogOpen, setIsAssignCollectionDialogOpen] =
    useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedAppId, setSelectedAppId] = useAtom(selectedAppIdAtom);
  const [view, setView] = useState<AppsView>("apps");
  const [openCollectionId, setOpenCollectionId] = useState<number | null>(null);
  const [isAddOrEditCollectionOpen, setIsAddOrEditCollectionOpen] =
    useState(false);
  const [editingCollection, setEditingCollection] =
    useState<AppCollection | null>(null);
  const [deletingCollection, setDeletingCollection] =
    useState<AppCollection | null>(null);
  const [isImportAppDialogOpen, setIsImportAppDialogOpen] = useState(false);

  useEffect(() => {
    if (create !== "blank") return;
    setIsImportAppDialogOpen(true);
    void navigate({
      to: "/apps",
      search: {},
      replace: true,
    });
  }, [create, navigate]);

  const openCollection = useMemo(
    () =>
      openCollectionId == null
        ? null
        : (collections.find((c) => c.id === openCollectionId) ?? null),
    [collections, openCollectionId],
  );

  const filteredCollections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter((c) => c.name.toLowerCase().includes(q));
  }, [collections, searchQuery]);

  const filteredApps = useMemo(() => {
    const sorted = sortAppsForShowcase(apps);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((app) => app.name.toLowerCase().includes(q));
  }, [apps, searchQuery]);

  // Fetch thumbnails for ALL apps once and filter client-side so typing in
  // the search box doesn't trigger a burst of IPC + filesystem reads. This
  // also lets the underlying query cache be shared with the featured
  // showcase on the home page.
  const allAppIds = useMemo(() => apps.map((a) => a.id), [apps]);
  const thumbnailByAppId = useAppThumbnails(allAppIds);

  const selectedApps = useMemo(
    () => apps.filter((a) => selectedAppIds.has(a.id)),
    [apps, selectedAppIds],
  );
  const visibleFilteredIds = useMemo(
    () => filteredApps.map((a) => a.id),
    [filteredApps],
  );
  const allVisibleSelected =
    visibleFilteredIds.length > 0 &&
    visibleFilteredIds.every((id) => selectedAppIds.has(id));

  const handleEnterSelectionMode = () => {
    setIsSelectionMode(true);
  };

  const handleExitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedAppIds(new Set());
  };

  const handleToggleSelect = (appId: number) => {
    setSelectedAppIds((prev) => {
      const next = new Set(prev);
      if (next.has(appId)) {
        next.delete(appId);
      } else {
        next.add(appId);
      }
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    setSelectedAppIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleFilteredIds) next.delete(id);
      } else {
        for (const id of visibleFilteredIds) next.add(id);
      }
      return next;
    });
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedAppIds.size === 0) return;
    const idsToDelete = [...selectedAppIds];
    setIsDeleting(true);
    try {
      const { results } = await ipc.app.deleteApps({ appIds: idsToDelete });

      const failed = results.filter((r) => !r.success);
      const succeededIds = new Set(
        results.filter((r) => r.success).map((r) => r.appId),
      );

      // Reset the active app atoms if the currently-active app was deleted,
      // so app-details and the sidebar don't render against a stale id.
      if (selectedAppId != null && succeededIds.has(selectedAppId)) {
        setSelectedAppId(null);
      }
      if (failed.length > 0) {
        const failedNames = failed
          .map((r) => apps.find((a) => a.id === r.appId)?.name ?? `#${r.appId}`)
          .join(", ");
        showError(
          t("pages.apps.failedDelete", {
            count: failed.length,
            names: failedNames,
          }),
        );
        // Keep only the failed ids selected so the user can retry.
        setSelectedAppIds(new Set(failed.map((r) => r.appId)));
        setIsBulkDeleteDialogOpen(false);
      } else {
        setSelectedAppIds(new Set());
        setIsBulkDeleteDialogOpen(false);
        setIsSelectionMode(false);
      }
      await refreshApps();
    } catch (error) {
      showError(error);
      setIsBulkDeleteDialogOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen w-full px-8 py-4">
      <div className="max-w-6xl mx-auto pb-12">
        <BackButton />

        <header className="mb-6 flex items-end justify-between gap-3">
          <h1 className="text-3xl font-bold">{t("pages.apps.title")}</h1>
          {view === "apps" && !isSelectionMode && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => setIsImportAppDialogOpen(true)}
                data-testid="apps-gallery-new-app-button"
                className="flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                {t("pages.apps.createFirstApp")}
              </Button>
              {apps.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleEnterSelectionMode}
                  data-testid="apps-gallery-select-button"
                  className="flex items-center gap-2"
                >
                  <CheckSquare className="h-4 w-4" />
                  {t("pages.apps.select")}
                </Button>
              )}
            </div>
          )}
        </header>

        <div className="mb-4">
          <div
            className={cn(
              "relative flex items-center border border-border rounded-2xl bg-(--background-lighter) transition-colors duration-200",
              "hover:border-primary/30",
              "focus-within:border-primary/30 focus-within:ring-1 focus-within:ring-primary/20",
            )}
          >
            <Search className="absolute start-4 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder={
                view === "apps"
                  ? t("pages.apps.searchApps")
                  : t("pages.apps.searchCollections")
              }
              aria-label={
                view === "apps"
                  ? t("pages.apps.searchAppsLabel")
                  : t("pages.apps.searchCollectionsLabel")
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent py-3 ps-11 pe-4 text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
        </div>

        <div className="mb-4">
          <AppsViewTabs
            value={view}
            onChange={(next) => {
              setView(next);
              setSearchQuery("");
              setOpenCollectionId(null);
              if (next !== "apps") {
                setIsSelectionMode(false);
                setSelectedAppIds(new Set());
              }
            }}
          />
        </div>

        {view === "apps" && isSelectionMode && (
          <div
            data-testid="apps-gallery-selection-toolbar"
            className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-border bg-(--background-lighter) px-3 py-2"
          >
            <div className="text-sm text-muted-foreground">
              <span data-testid="apps-gallery-selection-count">
                {selectedAppIds.size}
              </span>{" "}
              {t("pages.apps.selected")}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleToggleSelectAllVisible}
                disabled={visibleFilteredIds.length === 0}
                data-testid="apps-gallery-select-all-button"
              >
                {allVisibleSelected
                  ? t("pages.apps.clearVisible")
                  : t("pages.apps.selectAllVisible")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExitSelectionMode}
                data-testid="apps-gallery-cancel-select-button"
              >
                {t("pages.apps.cancel")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsAssignCollectionDialogOpen(true)}
                disabled={selectedAppIds.size === 0}
                data-testid="apps-gallery-bulk-add-to-collection-button"
                className="flex items-center gap-1"
              >
                <FolderPlus className="h-4 w-4" />
                {t("pages.apps.addToCollection", {
                  count: selectedAppIds.size,
                })}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setIsBulkDeleteDialogOpen(true)}
                disabled={selectedAppIds.size === 0}
                data-testid="apps-gallery-bulk-delete-button"
                className="flex items-center gap-1"
              >
                <Trash2 className="h-4 w-4" />
                {t("pages.apps.deleteSelected", { count: selectedAppIds.size })}
              </Button>
            </div>
          </div>
        )}

        {view === "apps" ? (
          loading ? (
            <div className="text-muted-foreground text-center py-12">
              {t("pages.apps.loadingApps")}
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <p className="text-muted-foreground text-center">
                {searchQuery
                  ? t("pages.apps.noAppsMatchSearch")
                  : t("pages.apps.noApps")}
              </p>
              {!searchQuery && (
                <Button onClick={() => navigate({ to: "/" })} size="sm">
                  {t("pages.apps.createFirstApp")}
                </Button>
              )}
            </div>
          ) : (
            <div
              data-testid="apps-grid"
              className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4"
            >
              {filteredApps.map((app) => (
                <AppShowcaseCard
                  key={app.id}
                  app={app}
                  thumbnailUrl={thumbnailByAppId.get(app.id) ?? null}
                  onClick={openApp}
                  isSelectionMode={isSelectionMode}
                  isSelected={selectedAppIds.has(app.id)}
                  onToggleSelect={handleToggleSelect}
                  onDelete={(appId) => {
                    setSelectedAppIds(new Set([appId]));
                    setIsBulkDeleteDialogOpen(true);
                  }}
                />
              ))}
            </div>
          )
        ) : openCollection ? (
          <CollectionDetailView
            collection={openCollection}
            apps={apps}
            collections={collections}
            onBack={() => setOpenCollectionId(null)}
          />
        ) : (
          <>
            <div className="mb-4 flex justify-end">
              <Button
                size="sm"
                onClick={() => {
                  setEditingCollection(null);
                  setIsAddOrEditCollectionOpen(true);
                }}
                className="flex items-center gap-1"
                data-testid="add-collection-button"
              >
                <Plus className="h-4 w-4" />
                {t("pages.apps.addCollection")}
              </Button>
            </div>
            {collectionsLoading ? (
              <div className="text-muted-foreground text-center py-12">
                {t("pages.apps.loadingCollections")}
              </div>
            ) : filteredCollections.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <p className="text-muted-foreground text-center">
                  {searchQuery
                    ? t("pages.apps.noCollectionsMatchSearch")
                    : t("pages.apps.noCollections")}
                </p>
                {!searchQuery && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingCollection(null);
                      setIsAddOrEditCollectionOpen(true);
                    }}
                  >
                    <Plus className="me-1 h-4 w-4" />
                    {t("pages.apps.addCollection")}
                  </Button>
                )}
              </div>
            ) : (
              <div
                data-testid="collections-grid"
                className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4"
              >
                {filteredCollections.map((c) => (
                  <CollectionFolderCard
                    key={c.id}
                    collection={c}
                    onOpen={(col) => setOpenCollectionId(col.id)}
                    onRename={(col) => {
                      setEditingCollection(col);
                      setIsAddOrEditCollectionOpen(true);
                    }}
                    onDelete={(col) => setDeletingCollection(col)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <Dialog
        open={isBulkDeleteDialogOpen}
        onOpenChange={(open) => {
          if (!isDeleting) setIsBulkDeleteDialogOpen(open);
        }}
      >
        <DialogContent className="max-w-sm p-4">
          <DialogHeader className="pb-2">
            <DialogTitle>
              {t("pages.apps.deleteApps", { count: selectedAppIds.size })}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("pages.apps.deleteAppsDescription")}
            </DialogDescription>
          </DialogHeader>
          {selectedApps.length > 0 && (
            <ul
              data-testid="apps-gallery-bulk-delete-list"
              className="max-h-40 overflow-y-auto rounded border border-border bg-(--background-lighter) px-3 py-2 text-xs text-foreground"
            >
              {selectedApps.map((app) => (
                <li key={app.id} className="truncate py-0.5">
                  {app.name}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsBulkDeleteDialogOpen(false)}
              disabled={isDeleting}
              size="sm"
            >
              {t("pages.apps.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmBulkDelete}
              disabled={isDeleting || selectedAppIds.size === 0}
              size="sm"
              className="flex items-center gap-1"
              data-testid="apps-gallery-bulk-delete-confirm-button"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {t("pages.apps.deleting")}
                </>
              ) : (
                <>
                  {t("pages.apps.deleteApps", { count: selectedAppIds.size })}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AssignAppsToCollectionDialog
        open={isAssignCollectionDialogOpen}
        onOpenChange={setIsAssignCollectionDialogOpen}
        apps={selectedApps}
        collections={collections}
        onAssigned={() => {
          setSelectedAppIds(new Set());
          setIsSelectionMode(false);
        }}
      />

      <AddOrEditCollectionDialog
        open={isAddOrEditCollectionOpen}
        onOpenChange={(next) => {
          setIsAddOrEditCollectionOpen(next);
          if (!next) setEditingCollection(null);
        }}
        collection={editingCollection}
        allApps={apps}
        collections={collections}
      />

      <DeleteCollectionDialog
        open={deletingCollection !== null}
        onOpenChange={(next) => {
          if (!next) setDeletingCollection(null);
        }}
        collection={deletingCollection}
        onDeleted={() => {
          if (openCollectionId === deletingCollection?.id) {
            setOpenCollectionId(null);
          }
          setDeletingCollection(null);
        }}
      />

      <ImportAppDialog
        isOpen={isImportAppDialogOpen}
        onClose={() => setIsImportAppDialogOpen(false)}
      />
    </div>
  );
}
