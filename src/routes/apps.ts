import { createRoute } from "@tanstack/react-router";
import { z } from "zod";
import { rootRoute } from "./root";
import AppsPage from "../pages/apps";

export const appsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apps",
  validateSearch: z.object({
    create: z.literal("blank").optional(),
  }),
  component: AppsPage,
});
