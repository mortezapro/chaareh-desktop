import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ListedApp } from "@/ipc/types/app";
import { ProjectActionDialog } from "./ProjectActionDialog";
import "@/i18n";

const mocks = vi.hoisted(() => ({
  deleteApp: vi.fn().mockResolvedValue(undefined),
  renameApp: vi.fn().mockResolvedValue(undefined),
  copyApp: vi.fn().mockResolvedValue(undefined),
  getApp: vi.fn().mockResolvedValue({ path: "current-folder" }),
  checkAppName: vi.fn().mockResolvedValue({ exists: false }),
  navigate: vi.fn(),
  assignApps: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/hooks/useAppCollections", () => ({
  useAppCollections: () => ({ collections: [], assignApps: mocks.assignApps }),
}));
vi.mock("@/lib/toast", () => ({ showError: vi.fn(), showSuccess: vi.fn() }));
vi.mock("@/ipc/types", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ipc/types")>();
  return {
    ...original,
    ipc: { ...original.ipc, app: { ...original.ipc.app, ...mocks } },
  };
});
const app = { id: 7, name: "Product app", path: "old-folder" } as ListedApp;
function setup(action: "rename" | "copy" | "delete" | "collection") {
  const onClose = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <ProjectActionDialog app={app} action={action} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}
describe("ProjectActionDialog", () => {
  beforeEach(() => vi.clearAllMocks());
  it("requires confirmation before deleting the targeted project", async () => {
    const onClose = setup("delete");
    expect(mocks.deleteApp).not.toHaveBeenCalled();
    expect(
      screen.getByText(/permanently deletes all project files/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteApp).toHaveBeenCalledWith({ appId: 7 }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
  it("renames the display name using the latest folder path", async () => {
    setup("rename");
    fireEvent.change(screen.getByLabelText("Project name"), {
      target: { value: "New name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mocks.renameApp).toHaveBeenCalledWith({
        appId: 7,
        appName: "New name",
        appPath: "current-folder",
      }),
    );
  });
  it.each([true, false])(
    "copies with the selected history option (%s)",
    async (withHistory) => {
      setup("copy");
      fireEvent.change(screen.getByLabelText("Project name"), {
        target: { value: "Copy name" },
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: withHistory
            ? "Copy with Git history"
            : "Copy without Git history",
        }),
      );
      await waitFor(() =>
        expect(mocks.copyApp).toHaveBeenCalledWith({
          appId: 7,
          newAppName: "Copy name",
          withHistory,
        }),
      );
    },
  );
  it("removes a project from its group through the shared dialog", async () => {
    const onClose = setup("collection");
    const buttons = screen.getAllByRole("button", {
      name: "Remove from group",
    });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(mocks.assignApps).toHaveBeenCalledWith({
        collectionId: null,
        appIds: [7],
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
  it("cancels deletion without invoking IPC", () => {
    const onClose = setup("delete");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(mocks.deleteApp).not.toHaveBeenCalled();
  });
});
