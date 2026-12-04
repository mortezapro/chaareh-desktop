import { createElement } from "react";
import { Route } from "@tanstack/react-router";
import { rootRoute } from "./root";
import ResourcesPage from "@/pages/resources";
import type { FilterType } from "@/components/LibraryFilterTabs";

export const libraryRoute = new Route({
  getParentRoute: () => rootRoute,
  path: "/library",
  validateSearch: (
    search: Record<string, unknown>,
  ): { filter?: FilterType } => ({
    filter:
      search.filter === "themes" ||
      search.filter === "prompts" ||
      search.filter === "media"
        ? search.filter
        : "all",
  }),
  component: () => createElement(ResourcesPage, { tab: "library" }),
});
