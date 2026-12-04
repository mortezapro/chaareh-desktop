import { createRoute, redirect } from "@tanstack/react-router";
import { rootRoute } from "./root";

export const backendPluginDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/plugins/backend/$slug",
  beforeLoad: () => {
    throw redirect({ to: "/plugins" });
  },
});
