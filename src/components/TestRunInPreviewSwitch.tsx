import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";

export function TestRunInPreviewSwitch() {
  const { settings, updateSettings } = useSettings();

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Switch
          id="enable-test-run-in-preview"
          aria-label="اجرای تست‌ها در پنل پیش‌نمایش"
          checked={!!settings?.enableTestRunInPreview}
          // Until settings load the switch reads `false` whatever the stored
          // value is, so a click here would send the *opposite* of what the
          // user sees the moment the query resolves.
          disabled={!settings}
          onCheckedChange={(checked) => {
            // The mutation surfaces its own error toast; swallowing the
            // rejection here keeps it from becoming an unhandled rejection.
            void updateSettings({ enableTestRunInPreview: checked }).catch(
              () => {},
            );
          }}
        />
        <Label htmlFor="enable-test-run-in-preview">
          اجرای تست‌ها در پنل پیش‌نمایش
        </Label>
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        اجرای تست‌ها با پنجرهٔ قابل مشاهده را به‌جای پنجره‌ای جداگانه، به نمای
        مرورگر بومی داخل پنل پیش‌نمایش می‌فرستد تا بتوانید روند اجرا را همان‌جا
        ببینید. این نما فقط تا پایان اجرا باقی می‌ماند؛ در زمان باز بودن آن،
        انتخاب مؤلفه، ویرایشگر بصری، حاشیه‌نویسی و ثبت کنسول در دسترس نیستند. هر
        تست یک صفحه و نشست مرورگر تازه دارد؛ بنابراین کوکی‌ها و داده‌های ذخیره‌شده
        میان تست‌ها منتقل نمی‌شوند.
      </p>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        خودکارسازی از اتصال احراز هویت‌شده‌ای استفاده می‌کند که فقط برای اجرای تست
        باز می‌شود و به صفحهٔ پیش‌نمایش ایزولهٔ همان تست محدود است.
      </p>
    </div>
  );
}
