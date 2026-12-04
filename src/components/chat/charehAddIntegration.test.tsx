import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";
import { previewModeAtom } from "@/atoms/appAtoms";
import { integrationProviderSelectionAtom } from "@/atoms/integrationAtoms";
import { CharehAddIntegration } from "./charehAddIntegration";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useIntegrationContinue", () => ({
  useIntegrationContinue: () => ({ canSkip: false }),
}));
vi.mock("@/user_input/hooks", () => ({
  usePendingIntegrations: () =>
    new Map([[7, { requestId: "request", chatId: 7 }]]),
}));
afterEach(cleanup);
describe("database integration card", () => {
  it("offers all three engines and opens setup for the selected engine", () => {
    const store = createStore();
    store.set(selectedChatIdAtom, 7);
    render(
      <Provider store={store}>
        <CharehAddIntegration>Choose a database</CharehAddIntegration>
      </Provider>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(3);
    fireEvent.click(
      screen.getByRole("button", { name: "projectDatabase.mysql" }),
    );
    expect(store.get(integrationProviderSelectionAtom).get("request")).toBe(
      "mysql",
    );
    expect(store.get(previewModeAtom)).toBe("configure");
  });
  it("honors an explicitly requested engine", () => {
    const store = createStore();
    store.set(selectedChatIdAtom, 7);
    render(
      <Provider store={store}>
        <CharehAddIntegration provider="postgres">
          Choose a database
        </CharehAddIntegration>
      </Provider>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "projectDatabase.postgres" }),
    ).toBeTruthy();
  });
  it("renders historical outcomes without interactive provider choices", () => {
    render(
      <CharehAddIntegration outcome="completed" provider="sqlite">
        Completed
      </CharehAddIntegration>,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});
