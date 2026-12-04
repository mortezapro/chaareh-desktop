import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";
import { SETTING_IDS } from "@/lib/settingsSearchIndex";

export function RunTypeScriptForWholeProjectSwitch() {
  const { settings, updateSettings } = useSettings();

  return (
    <div id={SETTING_IDS.runTypeScriptForWholeProject} className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Switch
          id="run-typescript-for-whole-project"
          aria-label="اجرای TypeScript برای کل پروژه"
          checked={!!settings?.runTypeScriptForWholeProject}
          onCheckedChange={(checked) => {
            void updateSettings({ runTypeScriptForWholeProject: checked });
          }}
        />
        <Label htmlFor="run-typescript-for-whole-project">
          اجرای TypeScript برای کل پروژه
        </Label>
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        ابزار بررسی نوعِ عامل محلی را وادار می‌کند به‌جای مسیرهای انتخاب‌شده، همیشه
        خطاهای کل پروژه را گزارش کند.
      </p>
    </div>
  );
}
