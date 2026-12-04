import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";

export function AutoApproveMcpSwitch() {
  const { settings, updateSettings } = useSettings();
  const isEnabled = !!settings?.autoApproveSafeMcpTools;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Switch
          id="enable-auto-approve-safe-mcp-tools"
          aria-label="نادیده‌گرفتن تأیید برای ابزارهای امن MCP"
          checked={isEnabled}
          onCheckedChange={(checked) => {
            updateSettings({
              autoApproveSafeMcpTools: checked,
            });
          }}
        />
        <Label htmlFor="enable-auto-approve-safe-mcp-tools">
          نادیده‌گرفتن تأیید برای ابزارهای امن MCP (حرفه‌ای)
        </Label>
      </div>
      <div className="text-sm text-gray-500 dark:text-gray-400">
        در حالت عامل، از یک مدل سریع برای ارزیابی هر فراخوانی ابزار MCP استفاده
        می‌شود و برای مواردی که امن به نظر می‌رسند درخواست تأیید نمایش داده
        نمی‌شود. عملیات پرخطر مانند حذف داده، ارسال پیام یا تغییر دسترسی همچنان
        تأیید می‌خواهند.
      </div>
    </div>
  );
}
