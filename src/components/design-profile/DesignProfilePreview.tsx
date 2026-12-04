import { Check, Search } from "lucide-react";
import { designProfileFa as fa } from "@/i18n/design-profile.fa";
import { getDesignPreviewTokens } from "@/shared/design-profile/preview";
import type { ProjectDesignProfile } from "@/shared/design-profile/schema";

export function DesignProfilePreview({
  profile,
}: {
  profile: ProjectDesignProfile;
}) {
  const tokens = getDesignPreviewTokens(profile);
  return (
    <section
      aria-label={fa.preview}
      className="overflow-hidden border shadow-sm"
      style={{
        background: tokens.surface,
        color: tokens.foreground,
        borderRadius: tokens.radius,
      }}
    >
      <nav
        className="flex items-center justify-between border-b px-4 py-3"
        aria-label="ناوبری نمونه"
      >
        <strong className="text-sm">{fa.sampleTitle}</strong>
        <span
          className="size-2 rounded-full"
          style={{ background: tokens.accent }}
        />
      </nav>
      <div className="grid p-4" style={{ gap: tokens.gap }}>
        <div className="rounded-[inherit] border p-3">
          <p className="mb-2 text-sm font-semibold">{fa.sampleCard}</p>
          <label
            className="flex min-h-11 items-center gap-2 rounded-md border px-3 focus-within:outline-2 focus-within:outline-offset-2"
            style={{ outlineColor: tokens.accent }}
          >
            <Search className="size-4" aria-hidden="true" />
            <input
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              placeholder={fa.sampleInput}
              aria-label={fa.sampleInput}
            />
          </label>
        </div>
        <div className="flex items-center gap-2 text-xs" role="status">
          <Check className="size-4" style={{ color: tokens.accent }} />
          {fa.sampleSuccess}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 px-4 text-sm text-white focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ background: tokens.accent, borderRadius: tokens.radius }}
          >
            {fa.primaryAction}
          </button>
          <button
            type="button"
            className="min-h-11 border px-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ borderRadius: tokens.radius }}
          >
            {fa.secondaryAction}
          </button>
        </div>
      </div>
    </section>
  );
}
