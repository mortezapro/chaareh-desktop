export type AppSidebarPanel =
  | "Apps"
  | "Library"
  | "Templates"
  | "Plugins"
  | "Settings";

export type AppSidebarItemTitle = AppSidebarPanel;

export function getRouteSidebarPanel(pathname: string): AppSidebarPanel | null {
  if (
    pathname === "/" ||
    pathname.startsWith("/apps") ||
    pathname.startsWith("/app-details") ||
    pathname === "/chat"
  ) {
    return "Apps";
  }

  if (pathname.startsWith("/library")) {
    return "Library";
  }
  if (pathname.startsWith("/templates")) return "Templates";
  if (pathname.startsWith("/plugins")) return "Plugins";
  if (pathname.startsWith("/settings")) return "Settings";

  return null;
}

export function getSelectedSidebarPanel({
  sidebarState,
  pathname,
}: {
  sidebarState: "expanded" | "collapsed";
  pathname: string;
}): AppSidebarPanel | null {
  if (sidebarState === "expanded") {
    return getRouteSidebarPanel(pathname);
  }

  return null;
}

export function isSidebarItemActive({
  title,
  pathname,
}: {
  title: AppSidebarItemTitle;
  pathname: string;
}) {
  if (title === "Apps") {
    return getRouteSidebarPanel(pathname) === "Apps";
  }
  if (title === "Library") {
    return pathname.startsWith("/library");
  }
  if (title === "Templates") {
    return pathname.startsWith("/templates");
  }
  if (title === "Plugins") {
    return pathname.startsWith("/plugins");
  }
  return pathname.startsWith("/settings");
}

export function shouldShowSelectedAppChatList({
  selectedPanel,
  selectedAppId,
  pathname,
}: {
  selectedPanel: AppSidebarPanel | null;
  selectedAppId: number | null;
  pathname: string;
}) {
  if (selectedPanel !== "Apps" || selectedAppId === null) {
    return false;
  }
  return pathname.startsWith("/app-details") || pathname === "/chat";
}
