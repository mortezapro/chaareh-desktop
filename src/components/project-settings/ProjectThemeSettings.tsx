import { useEffect, useState } from "react";
import { Palette } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { DesignProfileEditor } from "@/components/design-profile/DesignProfileEditor";
import { useAppDesignProfile } from "@/hooks/useAppDesignProfile";
import { useCustomThemes } from "@/hooks/useCustomThemes";
import { designProfileFa as fa } from "@/i18n/design-profile.fa";
import { ipc } from "@/ipc/types";
import { queryKeys } from "@/lib/queryKeys";
import { showError, showSuccess } from "@/lib/toast";
import {
  EMPTY_DESIGN_PROFILE,
  type ProjectDesignProfile,
} from "@/shared/design-profile/schema";

export function ProjectThemeSettings({ appId }: { appId: number }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useAppDesignProfile(appId);
  const { customThemes } = useCustomThemes();
  const [profile, setProfile] =
    useState<ProjectDesignProfile>(EMPTY_DESIGN_PROFILE);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setProfile(data);
  }, [data]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await ipc.template.setAppDesignProfile({ appId, profile });
      setProfile(saved);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.appTheme.byApp({ appId }),
      });
      showSuccess(fa.saved);
    } catch (error) {
      showError(error instanceof Error ? error : fa.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-w-0" data-testid="project-theme-settings" dir="rtl">
      <header className="mb-5 flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary">
          <Palette className="size-4" />
        </span>
        <div>
          <h2 className="text-sm font-medium">{fa.title}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            تنظیمات طراحی در درخواست‌های آینده استفاده می‌شود و بدون تأیید شما کد
            پروژه را تغییر نمی‌دهد.
          </p>
        </div>
      </header>
      {isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          در حال بارگذاری پروفایل طراحی…
        </p>
      ) : (
        <DesignProfileEditor
          value={profile}
          onChange={setProfile}
          onSave={save}
          customThemes={customThemes}
          saving={saving}
        />
      )}
    </section>
  );
}
