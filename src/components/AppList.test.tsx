import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppList } from "./AppList";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useLoadApps", () => ({
  useLoadApps: () => ({ apps: [], loading: false }),
}));
vi.mock("@/hooks/useOpenApp", () => ({ useOpenApp: () => vi.fn() }));
vi.mock("@/hooks/useAppCollections", () => ({
  useAppCollections: () => ({ collections: [] }),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ settings: {} }),
}));
vi.mock("./appItem", () => ({ AppItem: () => null }));
vi.mock("./AppSearchDialog", () => ({ AppSearchDialog: () => null }));
vi.mock("./ImportAppDialog", () => ({
  ImportAppDialog: ({
    isOpen,
    onClose,
  }: {
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label="Import project">
        <button onClick={onClose}>Close</button>
      </div>
    ) : null,
}));

describe("AppList project entry points", () => {
  it("keeps create and search in the toolbar without a duplicate import button", () => {
    render(<AppList show />);
    const buttons = screen.getAllByRole("button");
    expect(
      buttons.map(
        (button) => button.getAttribute("aria-label") || button.textContent,
      ),
    ).toEqual(["sidebar.newApp", "sidebar.searchApps"]);
  });

  it.each(["sidebar.newApp"])(
    "opens the shared import dialog from %s",
    (label) => {
      render(<AppList show />);
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(
        screen.getAllByRole("dialog", { name: "Import project" }),
      ).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
});
