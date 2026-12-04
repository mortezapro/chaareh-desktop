import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import { HomePlanModeMenuItem } from "./HomePlanModeMenuItem";

const mocks = vi.hoisted(() => ({
  mode: "local-agent",
  settings: {} as object | null,
  setMode: vi.fn(),
  setManual: vi.fn(),
  showError: vi.fn(),
}));
vi.mock("@/hooks/useChatMode", () => ({
  useChatMode: () => ({
    selectedMode: mocks.mode,
    settings: mocks.settings,
    setChatMode: mocks.setMode,
  }),
}));
vi.mock("jotai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jotai")>()),
  useSetAtom: () => mocks.setManual,
}));
vi.mock("@/lib/toast", () => ({ showError: mocks.showError }));

function renderMenu() {
  return render(
    <DropdownMenu open>
      <DropdownMenuTrigger>+</DropdownMenuTrigger>
      <DropdownMenuContent>
        <HomePlanModeMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>,
  );
}

describe("Home planning menu", () => {
  beforeEach(() => {
    mocks.mode = "local-agent";
    mocks.settings = {};
    mocks.setMode.mockReset().mockResolvedValue(undefined);
    mocks.setManual.mockReset();
    mocks.showError.mockReset();
  });
  it("enables Plan as an explicit choice for the first prompt", async () => {
    const user = userEvent.setup();
    renderMenu();
    const item = screen.getByRole("menuitemcheckbox", {
      name: "حالت برنامه‌ریزی",
    });
    expect(item.getAttribute("aria-checked")).toBe("false");
    await user.click(item);
    await waitFor(() => expect(mocks.setManual).toHaveBeenCalledWith(true));
    expect(mocks.setMode).toHaveBeenCalledWith("plan");
  });
  it("turns Plan off by returning to Agent", async () => {
    mocks.mode = "plan";
    const user = userEvent.setup();
    renderMenu();
    const item = screen.getByRole("menuitemcheckbox", {
      name: "حالت برنامه‌ریزی",
    });
    expect(item.getAttribute("aria-checked")).toBe("true");
    await user.click(item);
    await waitFor(() =>
      expect(mocks.setMode).toHaveBeenCalledWith("local-agent"),
    );
  });
  it("reports a failed mode change instead of marking it as applied", async () => {
    const error = new Error("Could not save mode");
    mocks.setMode.mockRejectedValue(error);
    const user = userEvent.setup();
    renderMenu();
    await user.click(
      screen.getByRole("menuitemcheckbox", { name: "حالت برنامه‌ریزی" }),
    );
    await waitFor(() => expect(mocks.showError).toHaveBeenCalledWith(error));
    expect(mocks.setManual).not.toHaveBeenCalled();
  });
});
