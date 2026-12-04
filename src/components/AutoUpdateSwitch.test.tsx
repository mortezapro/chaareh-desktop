import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AutoUpdateSwitch } from "./AutoUpdateSwitch";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    settings: { enableAutoUpdate: false },
    updateSettings: mocks.updateSettings,
  }),
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

vi.mock("@/components/ui/switch", () => ({
  Switch: ({ onCheckedChange, ...props }: any) => (
    <button {...props} onClick={() => onCheckedChange(true)} />
  ),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        "general.autoUpdate": "به روز رسانی خودکار برنامه",
        "general.autoUpdateChanged": "تنظیمات به‌روزرسانی خودکار تغییر کرد",
        "general.autoUpdateRestartRequired":
          "برای اعمال تنظیمات باید چاره را دوباره راه‌اندازی کنید.",
        "general.restartchareh": "راه‌اندازی مجدد چاره",
      })[key] ?? key,
  }),
}));

describe("AutoUpdateSwitch", () => {
  it("shows a localized notification when the setting changes", () => {
    render(<AutoUpdateSwitch />);

    fireEvent.click(
      screen.getByRole("button", { name: "به روز رسانی خودکار برنامه" }),
    );

    expect(mocks.toast).toHaveBeenCalledWith(
      "تنظیمات به‌روزرسانی خودکار تغییر کرد",
      expect.objectContaining({
        description: "برای اعمال تنظیمات باید چاره را دوباره راه‌اندازی کنید.",
        action: expect.objectContaining({ label: "راه‌اندازی مجدد چاره" }),
      }),
    );
  });
});
