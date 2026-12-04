import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectThemeSettings } from "./ProjectThemeSettings";

const { profile, setAppDesignProfile } = vi.hoisted(() => {
  const value = {
    schemaVersion: 1 as const,
    designSystemId: "material-3",
    designSystemVersion: "1",
    appearance: "dark" as const,
    personality: "friendly" as const,
    fidelity: "balanced" as const,
    influenceIds: [],
    customThemeId: null,
  };
  return { profile: value, setAppDesignProfile: vi.fn(async () => value) };
});

vi.mock("@/hooks/useAppDesignProfile", () => ({
  useAppDesignProfile: () => ({ data: profile, isLoading: false }),
}));
vi.mock("@/hooks/useCustomThemes", () => ({
  useCustomThemes: () => ({ customThemes: [], isLoading: false }),
}));
vi.mock("@/ipc/types", () => ({ ipc: { template: { setAppDesignProfile } } }));
vi.mock("@/lib/toast", () => ({ showError: vi.fn(), showSuccess: vi.fn() }));

describe("ProjectThemeSettings", () => {
  it("shows and saves the project's versioned design profile", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProjectThemeSettings appId={7} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "طراحی و ظاهر" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /Material Design 3/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByLabelText("تاریک")).toBeTruthy();
    expect(screen.queryByText("پیش‌نمایش زنده")).toBeNull();
    expect(screen.queryByRole("button", { name: "ایجاد مورد" })).toBeNull();
    expect(screen.queryByRole("button", { name: "مشاهده جزئیات" })).toBeNull();
    expect(screen.getByText("خلاصه انتخاب")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "ذخیره پروفایل طراحی" }),
    );
    expect(setAppDesignProfile).toHaveBeenCalledWith({ appId: 7, profile });
  });
});
