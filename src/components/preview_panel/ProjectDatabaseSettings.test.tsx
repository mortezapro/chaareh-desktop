import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  connect: vi.fn(),
  testConnection: vi.fn(),
  disconnect: vi.fn(),
}));
vi.mock("@/ipc/types", () => ({ ipc: { database: mocks } }));
vi.mock("@/hooks/useIntegrationContinue", () => ({
  useIntegrationContinue: () => ({ pendingIntegration: null }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key.replace("projectDatabase.", ""),
  }),
}));
import { ProjectDatabaseSettings } from "./ProjectDatabaseSettings";
import { databaseContracts } from "@/ipc/types/database";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ connections: [], needsReconnect: false });
  mocks.connect.mockImplementation(async (input) => {
    databaseContracts.connect.input.parse(input);
    return {};
  });
  mocks.testConnection.mockImplementation(async (input) => {
    databaseContracts.testConnection.input.parse(input);
    return { ok: true };
  });
});
afterEach(cleanup);
function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ProjectDatabaseSettings appId={12} />
    </QueryClientProvider>,
  );
}
describe("project database settings", () => {
  it("offers exactly the three database engines and connects SQLite", async () => {
    show();
    expect(screen.getByRole("button", { name: "sqlite" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "mysql" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "postgres" })).toBeTruthy();
    expect(screen.queryByText("Supabase")).toBeNull();
    expect(screen.queryByText("Neon")).toBeNull();
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "connect" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "connect" }));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          appId: 12,
          environment: "development",
          config: expect.objectContaining({
            provider: "sqlite",
            filename: "data/development.sqlite",
          }),
        }),
      ),
    );
  });
  it("uses the MySQL port and preserves edits after failed connection", async () => {
    mocks.connect.mockRejectedValue(new Error("Connection failed"));
    show();
    fireEvent.click(screen.getByRole("button", { name: "mysql" }));
    expect((screen.getByLabelText("port") as HTMLInputElement).value).toBe(
      "3306",
    );
    fireEvent.change(screen.getByLabelText("host"), {
      target: { value: "database.example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "private" },
    });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "connect" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "connect" }));
    await screen.findByText("Connection failed");
    expect((screen.getByLabelText("host") as HTMLInputElement).value).toBe(
      "database.example.com",
    );
    expect((screen.getByLabelText("password") as HTMLInputElement).type).toBe(
      "password",
    );
  });
  it("explains reconnection for old projects", async () => {
    mocks.list.mockResolvedValue({ connections: [], needsReconnect: true });
    show();
    expect(await screen.findByText("legacy")).toBeTruthy();
  });
});
