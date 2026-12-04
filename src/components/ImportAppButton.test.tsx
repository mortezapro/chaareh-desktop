import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportAppButton } from "./ImportAppButton";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: () => "پروژه‌ات را وارد کن" }),
}));
vi.mock("./ImportAppDialog", () => ({
  ImportAppDialog: ({
    isOpen,
    onClose,
  }: {
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <div role="dialog">
        <button onClick={onClose}>Close</button>
      </div>
    ) : null,
}));

describe("ImportAppButton", () => {
  it("opens and closes import from the accessible compact icon button", () => {
    render(<ImportAppButton iconOnly size="icon" variant="ghost" />);
    const button = screen.getByRole("button", { name: "پروژه‌ات را وارد کن" });
    expect(button.textContent).toBe("");
    expect(button.title).toBe("پروژه‌ات را وارد کن");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the text label for the default presentation", () => {
    render(<ImportAppButton />);
    expect(
      screen.getByRole("button", { name: "پروژه‌ات را وارد کن" }).textContent,
    ).toBe("پروژه‌ات را وارد کن");
  });
});
