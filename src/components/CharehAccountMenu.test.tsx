import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeepLinkProvider } from "@/contexts/DeepLinkContext";
import { earlyDeepLinkEvents } from "@/app_wiring/early_renderer_events";
import { CharehAccountMenu } from "./CharehAccountMenu";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  invalidateQueries: vi.fn(),
  resetQueries: vi.fn(),
  navigate: vi.fn(),
  showSuccess: vi.fn(),
  startHostedLogin: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("@/ipc/types", () => ({
  ipc: {
    charehAccount: {
      status: mocks.status,
      startHostedLogin: mocks.startHostedLogin,
      logout: mocks.logout,
    },
  },
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => mocks }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/lib/toast", () => ({ showSuccess: mocks.showSuccess }));

const signed = {
  signedIn: true,
  userId: "u1",
  workspaceId: "w1",
  name: "سارا",
  email: "sara@example.com",
  provider: "keycloak",
};
const unsigned = {
  ...signed,
  signedIn: false,
  userId: null,
  name: null,
  email: null,
};
const mount = () =>
  render(
    <DeepLinkProvider>
      <CharehAccountMenu />
    </DeepLinkProvider>,
  );
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.status.mockResolvedValue(unsigned);
  mocks.startHostedLogin.mockResolvedValue(undefined);
  mocks.logout.mockResolvedValue(undefined);
});

it("opens account chats from the signed-in account menu", async () => {
  mocks.status.mockResolvedValue(signed);
  mount();
  const trigger = await screen.findByRole("button", { name: "سارا" });
  expect(
    screen.queryByRole("menuitem", { name: "sidebar.accountChats" }),
  ).toBeNull();
  fireEvent.click(trigger);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "sidebar.accountChats" }),
  );
  expect(mocks.navigate).toHaveBeenCalledWith({ to: "/managed-chats" });
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
});

it.each([
  ["پروفایل من", "profile"],
  ["اشتراک و اعتبار", "billing"],
  ["تنظیمات حساب", "settings"],
])("opens the %s account subpage", async (title, section) => {
  mocks.status.mockResolvedValue(signed);
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "سارا" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: title }));
  expect(mocks.navigate).toHaveBeenCalledWith({
    to: "/account/$section",
    params: { section },
  });
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
});

it("opens login directly without showing any account menu while signed out", async () => {
  mount();
  await waitFor(() => expect(mocks.status).toHaveBeenCalled());
  const login = screen.getByRole("button", { name: "ورود به حساب" });
  await waitFor(() =>
    expect((login as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(login);
  expect(mocks.startHostedLogin).toHaveBeenCalledWith({});
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("menuitem")).toBeNull();
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("removes an open account menu when the user signs out", async () => {
  mocks.status.mockResolvedValue(signed);
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "سارا" }));
  mocks.status.mockResolvedValue(unsigned);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "خروج از حساب" }),
  );
  await screen.findByRole("button", { name: "ورود به حساب" });
  expect(screen.queryByRole("menuitem")).toBeNull();
  expect(screen.queryByRole("menu")).toBeNull();
});

it("does not expose account options while authentication status is loading", () => {
  mocks.status.mockImplementationOnce(() => new Promise(() => {}));
  mount();
  const login = screen.getByRole("button", { name: "ورود به حساب" });
  expect((login as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(login);
  expect(screen.queryByRole("menuitem")).toBeNull();
  expect(mocks.startHostedLogin).not.toHaveBeenCalled();
});

it("replays a callback received before mounting and welcomes the named user", async () => {
  earlyDeepLinkEvents.emit({ type: "chareh-account-auth-complete" });
  mocks.status.mockResolvedValue(signed);
  mount();
  await waitFor(() =>
    expect(mocks.showSuccess).toHaveBeenCalledWith("کاربر سارا، خوش آمدید"),
  );
  expect(screen.getByRole("button", { name: "سارا" })).toBeTruthy();
  expect(mocks.invalidateQueries).toHaveBeenCalled();
  expect(mocks.resetQueries).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(3));
  expect(mocks.showSuccess).toHaveBeenCalledTimes(1);
});

it("ignores a stale signed-out response that arrives after the callback", async () => {
  let resolveOld!: (value: typeof unsigned) => void;
  mocks.status.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  );
  mount();
  mocks.status.mockResolvedValue(signed);
  act(() => earlyDeepLinkEvents.emit({ type: "chareh-account-auth-complete" }));
  await waitFor(() => expect(mocks.showSuccess).toHaveBeenCalledTimes(1));
  await act(async () => resolveOld(unsigned));
  expect(screen.getByRole("button", { name: "سارا" })).toBeTruthy();
});

it("does not welcome on ordinary startup or when callback status is signed out", async () => {
  mount();
  await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(1));
  act(() => earlyDeepLinkEvents.emit({ type: "chareh-account-auth-complete" }));
  await waitFor(() => expect(mocks.status).toHaveBeenCalledTimes(2));
  expect(mocks.showSuccess).not.toHaveBeenCalled();
});
