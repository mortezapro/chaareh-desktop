import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSetAtom, useStore } from "jotai";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { ListedApp } from "@/ipc/types/app";
import { ipc } from "@/ipc/types";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";
import { useAppCollections } from "@/hooks/useAppCollections";
import { queryKeys } from "@/lib/queryKeys";
import { showError } from "@/lib/toast";
import { AssignAppsToCollectionDialog } from "./AssignAppsToCollectionDialog";
import type { ProjectAction } from "./appItem";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

type Props = { app: ListedApp; action: ProjectAction; onClose: () => void };

export function ProjectActionDialog({ app, action, onClose }: Props) {
  const { t } = useTranslation("common");
  const { collections } = useAppCollections();
  const queryClient = useQueryClient();
  const store = useStore();
  const setSelectedAppId = useSetAtom(selectedAppIdAtom);
  const setSelectedChatId = useSetAtom(selectedChatIdAtom);
  const navigate = useNavigate();
  const [name, setName] = useState(
    action === "copy" ? `${app.name} - Copy` : app.name,
  );
  const submitting = useRef(false);
  const mutation = useMutation({
    mutationFn: async (withHistory: boolean) => {
      if (action === "delete") {
        await ipc.app.deleteApp({ appId: app.id });
        return;
      }
      const appName = name.trim();
      if (!appName) throw new Error(t("sidebar.projectName"));
      if (action === "rename" && appName === app.name) return;
      const check = await ipc.app.checkAppName({ appName });
      if (check.exists) throw new Error(t("sidebar.nameTaken"));
      if (action === "rename") {
        // Read the current path at submission, since another window may have moved it.
        const current = await ipc.app.getApp(app.id);
        await ipc.app.renameApp({
          appId: app.id,
          appName,
          appPath: current.path,
        });
      } else {
        await ipc.app.copyApp({
          appId: app.id,
          newAppName: appName,
          withHistory,
        });
      }
    },
    onSuccess: async () => {
      if (action === "delete" && store.get(selectedAppIdAtom) === app.id) {
        setSelectedAppId(null);
        setSelectedChatId(null);
        void navigate({ to: "/", search: {} });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.apps.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.apps.detail({ appId: app.id }),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.appCollections.all,
        }),
        ...(action === "delete"
          ? [queryClient.invalidateQueries({ queryKey: queryKeys.chats.all })]
          : []),
      ]);
      onClose();
    },
    onError: (error) => {
      showError(error);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });
  const submit = (withHistory = true) => {
    if (submitting.current) return;
    submitting.current = true;
    mutation.mutate(withHistory);
  };

  if (action === "collection") {
    return (
      <AssignAppsToCollectionDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        apps={[app]}
        collections={collections}
        allowUnassigned
      />
    );
  }
  const title =
    action === "rename"
      ? "sidebar.renameProject"
      : action === "copy"
        ? "sidebar.duplicateProject"
        : "sidebar.deleteProject";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) onClose();
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {t(title)} — {app.name}
          </DialogTitle>
          <DialogDescription>
            {action === "delete"
              ? t("sidebar.deleteProjectWarning")
              : action === "rename"
                ? t("sidebar.renameProjectHint")
                : t("sidebar.duplicateProject")}
          </DialogDescription>
        </DialogHeader>
        {action !== "delete" && (
          <div className="space-y-2">
            <Label htmlFor="sidebar-project-name">
              {t("sidebar.projectName")}
            </Label>
            <Input
              id="sidebar-project-name"
              autoFocus
              value={name}
              disabled={mutation.isPending}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            {t("cancel")}
          </Button>
          {action === "copy" && (
            <Button
              variant="outline"
              disabled={mutation.isPending || !name.trim()}
              onClick={() => submit(false)}
            >
              {t("sidebar.copyWithoutHistory")}
            </Button>
          )}
          <Button
            variant={action === "delete" ? "destructive" : "default"}
            disabled={
              mutation.isPending || (action !== "delete" && !name.trim())
            }
            onClick={() => submit()}
          >
            {mutation.isPending
              ? t("loading")
              : action === "copy"
                ? t("sidebar.copyWithHistory")
                : action === "delete"
                  ? t("delete")
                  : t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
