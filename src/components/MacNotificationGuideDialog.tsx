import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";

interface MacNotificationGuideDialogProps {
  open: boolean;
  onClose: () => void;
}

export function MacNotificationGuideDialog({
  open,
  onClose,
}: MacNotificationGuideDialogProps) {
  const { t } = useTranslation("settings");

  return (
    <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("notifications.mac.title")}</DialogTitle>
          <DialogDescription>
            {t("notifications.mac.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-lg border p-3 space-y-1">
            <h4 className="text-sm font-medium">
              {t("notifications.mac.optionPromptTitle")}
            </h4>
            <p className="text-sm text-muted-foreground">
              {t("notifications.mac.optionPromptDescription")}
            </p>
          </div>

          <div className="rounded-lg border p-3 space-y-1">
            <h4 className="text-sm font-medium">
              {t("notifications.mac.optionSettingsTitle")}
            </h4>
            <p className="text-sm text-muted-foreground">
              {t("notifications.mac.optionSettingsDescription")}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={onClose}>{t("notifications.mac.gotIt")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
