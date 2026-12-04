import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppItem } from "./appItem";
import "@/i18n";
import type { ListedApp } from "@/ipc/types/app";

const mocks = vi.hoisted(() => ({
  showItemInFolder: vi.fn().mockResolvedValue(undefined),
  getApp: vi
    .fn()
    .mockResolvedValue({ resolvedPath: "E:/projects/product-app" }),
  addToFavorite: vi.fn().mockResolvedValue({ isFavorite: true }),
  openEntityInNewWindow: vi.fn().mockResolvedValue({
    windowSessionId: "10000000-0000-4000-8000-000000000001",
  }),
}));

vi.mock("@/ipc/types", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ipc/types")>();
  return {
    ...original,
    ipc: {
      ...original.ipc,
      app: {
        ...original.ipc.app,
        addToFavorite: mocks.addToFavorite,
        getApp: mocks.getApp,
      },
      system: {
        ...original.ipc.system,
        showItemInFolder: mocks.showItemInFolder,
      },
      windowInfrastructure: {
        ...original.ipc.windowInfrastructure,
        openEntityInNewWindow: mocks.openEntityInNewWindow,
      },
    },
  };
});

describe("AppItem", () => {
  beforeEach(() => {
    mocks.showItemInFolder.mockClear();
    mocks.getApp.mockClear();
    mocks.openEntityInNewWindow.mockClear();
    mocks.addToFavorite.mockClear();
  });

  function renderAppItem(
    enableMultiWindow: boolean,
    selectedAppId: number | null = null,
    isFavorite = false,
  ) {
    const handleAppClick = vi.fn();
    const onAction = vi.fn();
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false } },
    });
    queryClient.setQueryData(queryKeys.apps.all, [{ id: 7, isFavorite }]);
    render(
      <QueryClientProvider client={queryClient}>
        <AppItem
          onAction={onAction}
          app={
            {
              id: 7,
              name: "Product app",
              path: "product-app",
              createdAt: new Date("2026-07-01T00:00:00Z"),
              updatedAt: new Date("2026-07-01T00:00:00Z"),
              isFavorite,
              collectionId: null,
            } as ListedApp
          }
          handleAppClick={handleAppClick}
          selectedAppId={selectedAppId}
          enableMultiWindow={enableMultiWindow}
        />
      </QueryClientProvider>,
    );
    return { handleAppClick, queryClient, onAction };
  }

  it("opens the compact project row and exposes the current project", () => {
    const { handleAppClick: onOpen } = renderAppItem(false, 7);
    const row = screen.getByTestId("app-list-item-Product app");
    expect(row.getAttribute("aria-current")).toBe("page");
    expect(row.textContent).toContain("Product app");
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledWith(7);
  });

  it.each([false, true])(
    "toggles favorite from More without opening the project (favorite=%s)",
    async (isFavorite) => {
      mocks.addToFavorite.mockResolvedValueOnce({ isFavorite: !isFavorite });
      const { handleAppClick, queryClient } = renderAppItem(
        false,
        null,
        isFavorite,
      );
      fireEvent.click(
        screen.getByRole("button", { name: "More options for Product app" }),
      );
      fireEvent.click(
        await screen.findByRole("menuitem", {
          name: isFavorite ? "Remove from favorites" : "Add to favorites",
        }),
      );
      await waitFor(() =>
        expect(mocks.addToFavorite).toHaveBeenCalledWith({ appId: 7 }),
      );
      await waitFor(() =>
        expect(queryClient.getQueryData(queryKeys.apps.all)).toEqual([
          { id: 7, isFavorite: !isFavorite },
        ]),
      );
      expect(handleAppClick).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    "offers the same project actions (context=%s)",
    async (context) => {
      const { onAction, handleAppClick } = renderAppItem(false);
      if (context)
        fireEvent.contextMenu(screen.getByTestId("app-list-item-Product app"));
      else
        fireEvent.click(
          screen.getByRole("button", { name: "More options for Product app" }),
        );
      for (const name of [
        "Move to group…",
        "Show project folder",
        "Project settings",
        "Create a copy…",
        "Delete project…",
      ]) {
        expect(await screen.findByRole("menuitem", { name })).toBeTruthy();
      }
      fireEvent.click(
        await screen.findByRole("menuitem", { name: "Rename project…" }),
      );
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ id: 7 }),
        "rename",
      );
      expect(handleAppClick).not.toHaveBeenCalled();
    },
  );

  it("resolves the absolute folder before revealing an unselected project", async () => {
    const { handleAppClick } = renderAppItem(false);
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Product app" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Show project folder" }),
    );
    await waitFor(() =>
      expect(mocks.showItemInFolder).toHaveBeenCalledWith(
        "E:/projects/product-app",
      ),
    );
    expect(mocks.getApp).toHaveBeenCalledWith(7);
    expect(handleAppClick).not.toHaveBeenCalled();
  });

  it("opens settings for the targeted project", async () => {
    const { handleAppClick } = renderAppItem(false);
    fireEvent.click(
      screen.getByRole("button", { name: "More options for Product app" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Project settings" }),
    );
    expect(handleAppClick).toHaveBeenCalledWith(7);
  });

  it("hides the new-window entry point by default", () => {
    renderAppItem(false);

    fireEvent.contextMenu(screen.getByTestId("app-list-item-Product app"));

    expect(screen.queryByText("Open in New Window")).toBeNull();
  });

  it("explicitly duplicates an app surface when the experiment is enabled", async () => {
    renderAppItem(true);

    fireEvent.contextMenu(screen.getByTestId("app-list-item-Product app"));
    fireEvent.click(await screen.findByText("Open in New Window"));

    await waitFor(() =>
      expect(mocks.openEntityInNewWindow).toHaveBeenCalledWith({
        kind: "app",
        id: 7,
      }),
    );
  });
});
