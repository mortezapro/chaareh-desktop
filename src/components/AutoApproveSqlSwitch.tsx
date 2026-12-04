import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";

export function AutoApproveSqlSwitch() {
  const { settings, updateSettings } = useSettings();
  const isEnabled = !!settings?.autoApproveNonSchemaSql;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Switch
          id="enable-auto-approve-non-schema-sql"
          aria-label="نادیده‌گرفتن تأیید برای SQL غیرشِمایی"
          checked={isEnabled}
          onCheckedChange={(checked) => {
            updateSettings({
              autoApproveNonSchemaSql: checked,
            });
          }}
        />
        <Label htmlFor="enable-auto-approve-non-schema-sql">
          نادیده‌گرفتن تأیید برای SQL غیرشِمایی
        </Label>
      </div>
      <div className="text-sm text-gray-500 dark:text-gray-400">
        در حالت عامل، هنگام اجرای SQL که طرح‌وارهٔ پایگاه داده را تغییر نمی‌دهد،
        درخواست تأیید را نادیده بگیرید. تغییرات طرح‌واره همچنان به تأیید نیاز
        دارند.
      </div>
    </div>
  );
}
