import { useSettings } from "@/hooks/useSettings";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export function KeepPreviewsRunningSwitch() {
  const { settings, updateSettings } = useSettings();
  const isEnabled = settings?.previewIdleTimeoutPolicy === "never";

  return (
    <div className="flex items-center gap-2">
      <Switch
        id="keep-previews-running"
        aria-label="همیشه پیش‌نمایش برنامه‌ها را در حال اجرا نگه دار"
        checked={isEnabled}
        onCheckedChange={(checked) => {
          updateSettings({
            previewIdleTimeoutPolicy: checked ? "never" : "default",
          });
        }}
      />
      <Label htmlFor="keep-previews-running">
        همیشه پیش‌نمایش برنامه‌ها را در حال اجرا نگه دار
      </Label>
    </div>
  );
}
