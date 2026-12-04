import { useSettings } from "@/hooks/useSettings";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "react-i18next";

export function ContextCompactionSwitch() {
  const { settings, updateSettings } = useSettings();
  const { t } = useTranslation("settings");
  return (
    <div className="flex items-center gap-2">
      <Switch
        id="context-compaction"
        aria-label={t("general.contextCompaction")}
        checked={settings?.enableContextCompaction !== false}
        onCheckedChange={(checked) => {
          updateSettings({ enableContextCompaction: checked });
        }}
      />
      <Label htmlFor="context-compaction">
        {t("general.contextCompaction")}
      </Label>
    </div>
  );
}
