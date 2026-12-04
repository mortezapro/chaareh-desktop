import React, { useState } from "react";
import { Plus } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { CatalogSection } from "@/components/plugins/catalog/CatalogSection";
import { ManagedPluginsSection } from "@/components/plugins/ManagedPluginsSection";
import { PluginsList } from "@/components/plugins/PluginsList";
import { useTranslation } from "react-i18next";

const PluginsPage: React.FC = () => {
  const { t } = useTranslation("home");
  const [addDialogOpen, setAddDialogOpen] = useState(false);

  return (
    <div className="w-full min-w-0 min-h-screen px-4 py-6 sm:px-6 lg:px-8">
      <div className="w-full min-w-0 pb-12">
        <BackButton />
        <header className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row">
          <div className="text-start">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
              {t("pages.plugins.title")}
            </h1>
          </div>
          <Button className="shrink-0" onClick={() => setAddDialogOpen(true)}>
            <Plus className="me-2 h-4 w-4" />
            {t("pages.plugins.add")}
          </Button>
        </header>
        <section aria-labelledby="local-mcp-plugins-heading">
          <div className="mb-4">
            <h2
              id="local-mcp-plugins-heading"
              className="text-xl font-semibold text-gray-900 dark:text-white"
            >
              افزونه‌های دستگاه
            </h2>
          </div>
          <PluginsList
            addDialogOpen={addDialogOpen}
            onAddDialogOpenChange={setAddDialogOpen}
          />
          <CatalogSection />
        </section>
        <ManagedPluginsSection />
      </div>
    </div>
  );
};

export default PluginsPage;
