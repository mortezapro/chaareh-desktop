import { createElement } from "react";
import { Route } from "@tanstack/react-router";
import ResourcesPage from "@/pages/resources";
import { rootRoute } from "./root";

export const templatesRoute = new Route({
  getParentRoute: () => rootRoute,
  path: "/templates",
  component: () => createElement(ResourcesPage, { tab: "templates" }),
});
