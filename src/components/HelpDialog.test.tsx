import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Provider, createStore } from "jotai";
import { HelpDialog } from "./HelpDialog";
import { helpDialogAtom } from "@/atoms/helpDialogAtom";
const mocks = vi.hoisted(() => ({
  openExternalUrl: vi.fn(),
  getSessionDebugBundle: vi.fn(),
}));
vi.mock("@/ipc/types", () => ({
  ipc: {
    system: { openExternalUrl: mocks.openExternalUrl },
    misc: { getSessionDebugBundle: mocks.getSessionDebugBundle },
  },
}));
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
it("opens existing documentation and support pages", () => {
  const store = createStore();
  store.set(helpDialogAtom, { open: true });
  render(
    <Provider store={store}>
      <HelpDialog />
    </Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "باز کردن مستندات" }));
  expect(mocks.openExternalUrl).toHaveBeenLastCalledWith(
    "https://www.chaareh.com/docs",
  );
  fireEvent.click(screen.getByRole("button", { name: "ثبت درخواست پشتیبانی" }));
  expect(mocks.openExternalUrl).toHaveBeenLastCalledWith(
    "https://panel.chaareh.com/support",
  );
});
it("does not collect or upload a chat when opened from an old crash action", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const store = createStore();
  store.set(helpDialogAtom, { open: true, uploadChatId: 7 });
  render(
    <Provider store={store}>
      <HelpDialog />
    </Provider>,
  );
  expect(mocks.getSessionDebugBundle).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByText("گفت‌وگو با دستیار راهنمای چاره (پرو)")).toBeNull();
});
