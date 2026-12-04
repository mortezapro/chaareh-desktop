import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FilterType } from "@/components/LibraryFilterTabs";
import LibraryHomePage from "./library-home";
import TemplatesPage from "./templates";

export default function ResourcesPage({
  tab,
}: {
  tab: "library" | "templates";
}) {
  const { t, i18n } = useTranslation("common");
  const navigate = useNavigate();
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const filter = new URLSearchParams(search).get("filter");
  const activeFilter: FilterType =
    filter === "themes" || filter === "prompts" || filter === "media"
      ? filter
      : "themes";
  const value = tab === "templates" ? "templates" : activeFilter;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8">
      <h1 className="mb-5 text-2xl font-semibold">{t("sidebar.resources")}</h1>
      <Tabs
        value={value}
        orientation="horizontal"
        dir={i18n.dir()}
        onValueChange={(next) => {
          if (next === "templates") void navigate({ to: "/templates" });
          else if (
            next === "themes" ||
            next === "prompts" ||
            next === "media"
          ) {
            void navigate({ to: "/library", search: { filter: next } });
          }
        }}
      >
        <div className="mb-6 overflow-x-auto scrollbar-on-hover">
          <TabsList className="w-fit" aria-label={t("sidebar.resources")}>
            <TabsTrigger value="themes">{t("sidebar.themes")}</TabsTrigger>
            <TabsTrigger value="prompts">{t("sidebar.prompts")}</TabsTrigger>
            <TabsTrigger value="media">{t("sidebar.media")}</TabsTrigger>
            <TabsTrigger value="templates">
              {t("sidebar.templates")}
            </TabsTrigger>
          </TabsList>
        </div>
        {(["themes", "prompts", "media"] as const).map((filter) => (
          <TabsContent key={filter} value={filter}>
            <LibraryHomePage embedded filter={filter} />
          </TabsContent>
        ))}
        <TabsContent value="templates">
          <TemplatesPage embedded />
        </TabsContent>
      </Tabs>
    </div>
  );
}
