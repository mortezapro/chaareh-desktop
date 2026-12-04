import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/useSettings";

export function BlockUnsafeNpmPackagesSwitch() {
  const { settings, updateSettings } = useSettings();

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Switch
          id="block-unsafe-npm-packages"
          aria-label="مسدودکردن بسته‌های ناامن npm"
          checked={settings?.blockUnsafeNpmPackages ?? true}
          onCheckedChange={(checked) => {
            updateSettings({
              blockUnsafeNpmPackages: checked,
            });
          }}
        />
        <Label htmlFor="block-unsafe-npm-packages">
          مسدودکردن بسته‌های ناامن npm
        </Label>
      </div>
      <div className="text-sm text-gray-500 dark:text-gray-400">
        از socket.dev برای شناسایی و مسدود کردن بسته‌های ناامن استفاده می‌کند.
      </div>
    </div>
  );
}
