import { designProfileFa as fa } from "@/i18n/design-profile.fa";
import {
  DESIGN_APPEARANCES,
  DESIGN_FIDELITIES,
  DESIGN_PERSONALITIES,
  type ProjectDesignProfile,
} from "@/shared/design-profile/schema";
import { designSystemCatalog } from "@/shared/design-profile/catalog";
import type { CustomTheme } from "@/ipc/types";

const appearanceLabels = {
  system: fa.device,
  light: fa.light,
  dark: fa.dark,
  "high-contrast": fa.highContrast,
} as const;
const personalityLabels = {
  minimal: fa.minimal,
  enterprise: fa.enterprise,
  friendly: fa.friendly,
  bold: fa.bold,
  luxury: fa.luxury,
  playful: fa.playful,
  developer: fa.developer,
} as const;
const fidelityLabels = {
  inspired: fa.inspired,
  balanced: fa.balanced,
  strict: fa.strict,
} as const;

function ChoiceGroup<T extends string>({
  legend,
  values,
  value,
  labels,
  onChange,
}: {
  legend: string;
  values: readonly T[];
  value: T;
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((item) => (
          <label
            key={item}
            className={`cursor-pointer rounded-lg border px-3 py-2 text-xs ${value === item ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"}`}
          >
            <input
              className="sr-only"
              type="radio"
              checked={value === item}
              onChange={() => onChange(item)}
            />
            {labels[item]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DesignProfileEditor({
  value,
  onChange,
  onSave,
  customThemes = [],
  saving = false,
}: {
  value: ProjectDesignProfile;
  onChange: (value: ProjectDesignProfile) => void;
  onSave?: () => void;
  customThemes?: CustomTheme[];
  saving?: boolean;
}) {
  const update = <K extends keyof ProjectDesignProfile>(
    key: K,
    next: ProjectDesignProfile[K],
  ) => onChange({ ...value, [key]: next });
  const toggleInfluence = (id: string) => {
    const selected = value.influenceIds.includes(id);
    if (!selected && value.influenceIds.length >= 2) return;
    update(
      "influenceIds",
      selected
        ? value.influenceIds.filter((entry) => entry !== id)
        : [...value.influenceIds, id],
    );
  };
  return (
    <div dir="rtl" className="space-y-6">
      <div className="space-y-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">{fa.designSystem}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              {
                id: null,
                nameFa: fa.none,
                descriptionFa: "بدون قواعد یک سیستم مشخص",
                version: "1",
                preview: { accent: "#71717a" },
              },
              ...designSystemCatalog,
            ].map((system) => {
              const active = value.designSystemId === system.id;
              return (
                <button
                  key={system.id ?? "none"}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({
                      ...value,
                      designSystemId: system.id,
                      designSystemVersion: system.version,
                      influenceIds: value.influenceIds.filter(
                        (id) => id !== system.id,
                      ),
                    })
                  }
                  className={`min-h-20 rounded-xl border p-3 text-right transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${active ? "border-primary bg-primary/5" : "hover:bg-muted/60"}`}
                >
                  <span className="mb-1 flex items-center gap-2 text-sm font-medium">
                    <span
                      className="size-3 rounded-full"
                      style={{ background: system.preview.accent }}
                    />
                    {system.nameFa}
                  </span>
                  <span className="block text-xs leading-5 text-muted-foreground">
                    {system.descriptionFa}
                  </span>
                  {active && (
                    <span className="mt-1 block text-[11px] text-primary">
                      {fa.selected} · نسخه {system.version}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>
        <ChoiceGroup
          legend={fa.appearance}
          values={DESIGN_APPEARANCES}
          value={value.appearance}
          labels={appearanceLabels}
          onChange={(next) => update("appearance", next)}
        />
        <ChoiceGroup
          legend={fa.personality}
          values={DESIGN_PERSONALITIES}
          value={value.personality}
          labels={personalityLabels}
          onChange={(next) => update("personality", next)}
        />
        <ChoiceGroup
          legend={fa.fidelity}
          values={DESIGN_FIDELITIES}
          value={value.fidelity}
          labels={fidelityLabels}
          onChange={(next) => update("fidelity", next)}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{fa.influences}</legend>
          <p className="text-xs text-muted-foreground">{fa.influenceHelp}</p>
          <div className="flex flex-wrap gap-2">
            {designSystemCatalog
              .filter((system) => system.id !== value.designSystemId)
              .map((system) => (
                <label
                  key={system.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={value.influenceIds.includes(system.id)}
                    disabled={
                      !value.influenceIds.includes(system.id) &&
                      value.influenceIds.length >= 2
                    }
                    onChange={() => toggleInfluence(system.id)}
                  />
                  {system.nameFa}
                </label>
              ))}
          </div>
        </fieldset>
        {customThemes.length > 0 && (
          <label className="grid gap-2 text-sm font-semibold">
            {fa.customTheme}
            <select
              className="min-h-11 rounded-lg border bg-background px-3 text-sm font-normal"
              value={value.customThemeId ?? ""}
              onChange={(event) =>
                update(
                  "customThemeId",
                  event.target.value ? Number(event.target.value) : null,
                )
              }
            >
              <option value="">{fa.none}</option>
              {customThemes.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="space-y-3 border-t pt-4">
        <div className="rounded-xl bg-muted/60 p-3 text-xs leading-6">
          <strong className="block">{fa.summary}</strong>
          {designSystemCatalog.find((item) => item.id === value.designSystemId)
            ?.nameFa ?? fa.none}{" "}
          · {appearanceLabels[value.appearance]} ·{" "}
          {personalityLabels[value.personality]} ·{" "}
          {fidelityLabels[value.fidelity]}
        </div>
        {onSave && (
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {saving ? "در حال ذخیره…" : fa.save}
          </button>
        )}
      </div>
    </div>
  );
}
