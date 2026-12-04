import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import faChat from "@/i18n/locales/fa/chat.json";
import { CharehQuestionnaire } from "./CharehQuestionnaire";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { dir: () => "rtl" },
    t: (key: string, options?: { count: number }) => {
      const label =
        faChat.questionnaireResponses[
          key.split(".")[1] as keyof typeof faChat.questionnaireResponses
        ];
      return label.replace("{{count}}", String(options?.count ?? ""));
    },
  }),
}));

describe("Persian questionnaire responses", () => {
  it("translates the summary and keeps navigation at the right with RTL arrows", () => {
    render(
      <CharehQuestionnaire>
        {
          '<qa question="پرسش اول" type="text">پاسخ اول</qa><qa question="پرسش دوم" type="text">پاسخ دوم</qa>'
        }
      </CharehQuestionnaire>,
    );
    expect(screen.getByText("پاسخ‌های پرسش‌نامه")).toBeTruthy();
    expect(screen.getByText("2 پاسخ ثبت‌شده")).toBeTruthy();
    expect(screen.getByText("پاسخ", { exact: true })).toBeTruthy();
    const previous = screen.getByRole("button", { name: "پرسش پیشین" });
    const next = screen.getByRole("button", { name: "پرسش بعدی" });
    expect(previous.closest('[dir="rtl"]')).not.toBeNull();
    expect(previous.parentElement?.classList.contains("order-1")).toBe(true);
    expect(previous.parentElement?.firstElementChild).toBe(previous);
    expect(
      previous.querySelector("svg")?.classList.contains("rtl:rotate-180"),
    ).toBe(true);
    expect((previous as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(next);
    expect(screen.getByText("پرسش دوم")).toBeTruthy();
    expect(screen.getByText("پاسخ دوم")).toBeTruthy();
    expect((next as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(previous);
    expect(screen.getByText("پرسش اول")).toBeTruthy();
  });
});
