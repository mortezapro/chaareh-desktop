import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PluginsList } from "./PluginsList";
import "@/i18n";

const mocks = vi.hoisted(() => ({
  updateServer: vi.fn().mockResolvedValue(undefined),
  deleteServer: vi.fn().mockResolvedValue(undefined),
  navigate: vi.fn(),
  catalogLoading: false,
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("./AddPluginDialog", () => ({
  AddPluginDialog: () => null,
  useOauthStorageEncrypted: () => true,
}));
vi.mock("./usePluginConnect", () => ({
  usePluginConnect: () => ({
    connectingServerId: null,
    feedbackFor: () => null,
    onServerCreated: vi.fn(),
    onConnect: vi.fn(),
  }),
}));
vi.mock("@/hooks/useMcpCatalog", () => ({
  useMcpCatalog: () => ({
    isLoading: mocks.catalogLoading,
    data: {
      entries: [
        {
          slug: "needs-key",
          inputs: [
            {
              kind: "header",
              key: "Authorization",
              label: "API key",
              required: true,
            },
          ],
        },
      ],
    },
  }),
}));
vi.mock("@/hooks/useMcp", () => ({
  useMcp: () => ({
    servers: [
      {
        id: 1,
        name: "Ready",
        transport: "stdio",
        command: "node",
        enabled: false,
      },
      {
        id: 2,
        name: "Needs key",
        transport: "http",
        catalogSlug: "needs-key",
        headersJson: {},
        enabled: false,
      },
    ],
    toolsByServer: {},
    statusByServer: {},
    consentsMap: {},
    isServersLoading: false,
    updateServer: mocks.updateServer,
    deleteServer: mocks.deleteServer,
    refetchAll: vi.fn(),
    toggleEnabled: vi.fn(),
  }),
}));

describe("PluginsList table wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.catalogLoading = false;
  });
  it("does not enable plugins with missing required setup fields", async () => {
    render(
      <PluginsList addDialogOpen={false} onAddDialogOpenChange={vi.fn()} />,
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all visible plugins" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Enable selected" }));
    await waitFor(() => expect(mocks.updateServer).toHaveBeenCalledTimes(1));
    expect(mocks.updateServer).toHaveBeenCalledWith({ id: 1, enabled: true });
  });
  it("locks catalog plugins while their setup requirements are loading", () => {
    mocks.catalogLoading = true;
    render(
      <PluginsList addDialogOpen={false} onAddDialogOpenChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Needs key" }));
    expect(
      screen
        .getByRole("button", { name: "Enable selected" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
  it("opens settings in the list and closes them without navigation", async () => {
    render(
      <PluginsList addDialogOpen={false} onAddDialogOpenChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Ready" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("plugin-settings")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Open Ready", hidden: true }),
    ).toBeTruthy();
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
