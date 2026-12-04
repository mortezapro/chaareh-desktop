import { Button } from "@/components/ui/button";
import type { Theme } from "@/shared/themes";
import { Copy, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";

export function BuiltInThemeCard({
  theme,
  onCopyAndEdit,
}: {
  theme: Theme;
  onCopyAndEdit: (theme: Theme) => void;
}) {
  const { t } = useTranslation("home");

  return (
    <div
      data-testid={`built-in-theme-card-${theme.id}`}
      className="rounded-lg border bg-(--background-lightest) p-4"
    >
      <Palette className="mb-3 h-5 w-5 text-muted-foreground" />
      <h3 className="text-lg font-semibold">{theme.name}</h3>
      <p className="mt-1 min-h-10 text-sm text-muted-foreground">
        {theme.description}
      </p>
      <Button
        className="mt-4 w-full"
        variant="outline"
        onClick={() => onCopyAndEdit(theme)}
      >
        <Copy className="me-2 h-4 w-4" />
        {t("pages.themes.copyAndEdit")}
      </Button>
    </div>
  );
}
