import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";
import { useTranslation } from "react-i18next";

export function MultiWindowExperimentSwitch() {
  const { settings, updateSettings } = useSettings();
  const { t } = useTranslation("settings");

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Switch
          id="enable-multi-window"
          aria-label={t("general.enableMultipleWindows")}
          checked={!!settings?.enableMultiWindow}
          onCheckedChange={(checked) => {
            void updateSettings({ enableMultiWindow: checked });
          }}
        />
        <Label htmlFor="enable-multi-window">
          {t("general.enableMultipleWindows")}
        </Label>
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {t("general.enableMultipleWindowsDescription")}
      </p>
    </div>
  );
}
