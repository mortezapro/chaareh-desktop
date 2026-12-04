import { useState } from "react";
import { useCustomThemes } from "@/hooks/useCustomThemes";
import { CustomThemeDialog } from "@/components/CustomThemeDialog";
import { BuiltInThemeCard } from "@/components/BuiltInThemeCard";
import { Button } from "@/components/ui/button";
import { Plus, Palette } from "lucide-react";
import { LibraryCard } from "@/components/LibraryCard";
import { useTranslation } from "react-i18next";
import { themesData, type Theme } from "@/shared/themes";

export default function ThemesPage() {
  const { t } = useTranslation("home");
  const { customThemes, isLoading } = useCustomThemes();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [templateTheme, setTemplateTheme] = useState<Theme | null>(null);

  const openTemplateEditor = (theme: Theme) => {
    setTemplateTheme(theme);
    setCreateDialogOpen(true);
  };

  const handleDialogOpenChange = (open: boolean) => {
    setCreateDialogOpen(open);
    if (!open) setTemplateTheme(null);
  };

  return (
    <div className="w-full px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="flex items-center text-2xl font-bold sm:text-3xl">
            <Palette className="me-2 h-7 w-7 sm:h-8 sm:w-8" />
            {t("pages.library.themes")}
          </h1>
          <Button
            className="w-full sm:w-auto"
            onClick={() => {
              setTemplateTheme(null);
              setCreateDialogOpen(true);
            }}
          >
            <Plus className="me-2 h-4 w-4" /> {t("pages.library.newTheme")}
          </Button>
        </div>

        <section className="mb-10" aria-labelledby="built-in-themes-heading">
          <div className="mb-4">
            <h2 id="built-in-themes-heading" className="text-xl font-semibold">
              {t("pages.themes.builtInTitle")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("pages.themes.builtInDescription")}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {themesData.map((theme) => (
              <BuiltInThemeCard
                key={theme.id}
                theme={theme}
                onCopyAndEdit={openTemplateEditor}
              />
            ))}
          </div>
        </section>

        <section aria-labelledby="custom-themes-heading">
          <h2 id="custom-themes-heading" className="mb-4 text-xl font-semibold">
            {t("pages.themes.customTitle")}
          </h2>
          {isLoading ? (
            <div>{t("pages.library.loading")}</div>
          ) : customThemes.length === 0 ? (
            <div className="text-muted-foreground">
              {t("pages.library.noCustomThemes")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {customThemes.map((theme) => (
                <LibraryCard
                  key={theme.id}
                  item={{ type: "theme", data: theme }}
                />
              ))}
            </div>
          )}
        </section>

        <CustomThemeDialog
          open={createDialogOpen}
          onOpenChange={handleDialogOpenChange}
          initialTheme={
            templateTheme
              ? {
                  name: `${templateTheme.name} Copy`,
                  description: templateTheme.description,
                  prompt: templateTheme.prompt.trim(),
                }
              : null
          }
        />
      </div>
    </div>
  );
}
