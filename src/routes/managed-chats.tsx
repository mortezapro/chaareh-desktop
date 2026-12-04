import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "./root";
import ManagedChatsPage from "../pages/managed-chats";
export const managedChatsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/managed-chats",
  component: ManagedChatsPage,
});
