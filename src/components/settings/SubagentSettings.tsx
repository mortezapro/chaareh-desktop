import { SETTING_IDS } from "@/lib/settingsSearchIndex";
import { useSettings } from "@/hooks/useSettings";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface SettingRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  experimental?: boolean;
}

function SettingRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  experimental,
}: SettingRowProps) {
  return (
    <div id={id} className="space-y-1">
      <div className="flex items-center gap-2">
        <Switch
          id={`${id}-switch`}
          aria-label={label}
          checked={checked}
          onCheckedChange={onCheckedChange}
        />
        <Label htmlFor={`${id}-switch`}>{label}</Label>
        {experimental && (
          <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
            آزمایشی
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

export function AutoFixReviewIssuesSwitch({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { settings, updateSettings } = useSettings();
  if (!settings) return null;

  return (
    <div className={compact ? "flex items-center gap-2" : "space-y-1"}>
      <Switch
        id={compact ? "findings-auto-fix-review" : "auto-fix-review-issues"}
        aria-label="اصلاح خودکار ایرادهای کد"
        checked={!!settings.autoFixReviewIssues}
        onCheckedChange={(checked) =>
          updateSettings({ autoFixReviewIssues: checked })
        }
      />
      <Label
        htmlFor={
          compact ? "findings-auto-fix-review" : "auto-fix-review-issues"
        }
        className={compact ? "text-xs" : undefined}
      >
        اصلاح خودکار ایرادهای کد
      </Label>
    </div>
  );
}

export function SubagentSettings() {
  const { settings, updateSettings } = useSettings();
  if (!settings) return null;

  return (
    <div className="mt-6 space-y-4 border-t pt-5">
      <div>
        <h3 className="font-medium">ایجنت‌های کمکی (Sub-agent)</h3>
        <p className="text-sm text-muted-foreground">
          ایجنت اصلی می‌تواند برای بررسی کد، پیدا کردن ایرادها و کدنویسی از
          ایجنت‌های دیگر کمک بگیرد.
        </p>
      </div>
      <SettingRow
        id={SETTING_IDS.enableExplorerSubagent}
        label="بررسی کد با ایجنت کمکی"
        description="یک ایجنت کمکی (Explorer) کد را بررسی می‌کند و گزارش می‌دهد، بدون اینکه فایل‌ها را تغییر بدهد."
        checked={!!settings.enableExplorerSubagent}
        onCheckedChange={(checked) =>
          updateSettings({ enableExplorerSubagent: checked })
        }
      />
      <SettingRow
        id={SETTING_IDS.enableAutoReview}
        label="بررسی خودکار تغییرات کد"
        description="بعد از تمام‌شدن تغییرات، Reviewer کد را بررسی می‌کند و ایرادها را گزارش می‌دهد."
        checked={!!settings.enableAutoReview}
        onCheckedChange={(checked) =>
          updateSettings({ enableAutoReview: checked })
        }
      />
      <SettingRow
        id={SETTING_IDS.enableImplementerSubagent}
        label="کدنویسی با ایجنت کمکی"
        description="ایجنت اصلی می‌تواند بخشی از کدنویسی را به Implementer بسپارد. تأییدهای لازم همچنان از شما گرفته می‌شود."
        checked={!!settings.enableImplementerSubagent}
        onCheckedChange={(checked) =>
          updateSettings({ enableImplementerSubagent: checked })
        }
        experimental
      />
      <SettingRow
        id={SETTING_IDS.enableAdvancedSubagents}
        label="مدیریت ایجنت‌های کمکی"
        description="ایجنت اصلی می‌تواند وضعیت ایجنت‌های کمکی را ببیند، به آن‌ها پیام بدهد یا کارشان را متوقف کند."
        checked={!!settings.enableAdvancedSubagents}
        onCheckedChange={(checked) =>
          updateSettings({ enableAdvancedSubagents: checked })
        }
        experimental
      />
      <div id={SETTING_IDS.autoFixReviewIssues} className="space-y-1">
        <AutoFixReviewIssuesSwitch />
        <p className="text-sm text-muted-foreground">
          برای اصلاح ایرادها، تأییدهای لازم همچنان از شما گرفته می‌شود. اگر پیامی
          در صف باشد، اصلاح خودکار با فرصت ۱۰ ثانیه‌ای برای لغو انجام می‌شود؛ حتی
          وقتی این گزینه خاموش است.
        </p>
      </div>
    </div>
  );
}
