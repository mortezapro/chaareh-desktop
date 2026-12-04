import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ captureException: vi.fn() }),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        "boundary.title": "متأسفیم، چنین اتفاقی نباید می‌افتاد!",
        "boundary.description": "هنگام بارگذاری برنامه خطایی رخ داد...",
        "boundary.errorName": "نام خطا",
        "boundary.errorMessage": "پیام خطا",
        "boundary.defaultErrorName": "خطا",
        "boundary.firstPromptProviderRequired":
          "کنترل‌گر شروع برنامه باید داخل فراهم‌کنندهٔ مربوط به شروع برنامه استفاده شود.",
        "boundary.preparingReport": "در حال آماده‌سازی گزارش...",
        "boundary.reportBug": "گزارش خطا",
        "boundary.tipLabel": "نکته",
        "boundary.tipDescription":
          "به‌عنوان یک راه‌حل موقت، چاره را ببندید و دوباره باز کنید.",
      })[key] ?? key,
  }),
}));

describe("ErrorBoundary", () => {
  it("renders its user-facing content through the errors locale", () => {
    render(
      <ErrorBoundary error={new Error("خرابی آزمایشی")} reset={vi.fn()} />,
    );

    expect(
      screen.getByRole("heading", {
        name: "متأسفیم، چنین اتفاقی نباید می‌افتاد!",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText("هنگام بارگذاری برنامه خطایی رخ داد..."),
    ).toBeTruthy();
    expect(screen.getByText("نام خطا:")).toBeTruthy();
    expect(screen.getByText("پیام خطا:")).toBeTruthy();
    expect(screen.getByRole("button", { name: "گزارش خطا" })).toBeTruthy();
    expect(screen.getByText("نکته:")).toBeTruthy();
    expect(
      screen.getByText(
        "به‌عنوان یک راه‌حل موقت، چاره را ببندید و دوباره باز کنید.",
      ),
    ).toBeTruthy();
  });

  it("localizes the first-prompt provider error details", () => {
    render(
      <ErrorBoundary
        error={
          new Error("useFirstPromptController requires FirstPromptProvider")
        }
        reset={vi.fn()}
      />,
    );

    expect(screen.getByText("خطا")).toBeTruthy();
    expect(
      screen.getByText(
        "کنترل‌گر شروع برنامه باید داخل فراهم‌کنندهٔ مربوط به شروع برنامه استفاده شود.",
      ),
    ).toBeTruthy();
  });
});
