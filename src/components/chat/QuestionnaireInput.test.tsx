import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QuestionnaireInput } from "./QuestionnaireInput";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      (
        {
          "questionnaireNavigation.previous": "قبلی",
          "questionnaireNavigation.next": "بعدی",
          "questionnaireNavigation.submit": "ارسال پاسخ‌ها",
          "questionnaireNavigation.submitting": "در حال ارسال…",
        } as Record<string, string>
      )[key] ?? key,
    i18n: { dir: () => "rtl" },
  }),
}));

vi.mock("@/user_input/hooks", () => ({
  usePendingQuestionnaires: () =>
    new Map([
      [
        7,
        {
          chatId: 7,
          requestId: "questionnaire-1",
          questions: [
            {
              id: "framework",
              type: "radio",
              question: "Which framework?",
              options: ["React", "Vue"],
            },
          ],
          isResponding: true,
        },
      ],
    ]),
}));

vi.mock("@/atoms/chatAtoms", async () => {
  const { atom } = await import("jotai");
  return { selectedChatIdAtom: atom(7) };
});

vi.mock("@/user_input/read_model", () => ({
  getUserInputReadModel: () => ({ respond: vi.fn() }),
}));

describe("QuestionnaireInput", () => {
  it("keeps the questionnaire visible and disables it while submitting", () => {
    const { container } = render(<QuestionnaireInput />);

    expect(screen.queryByText("در حال ارسال…")).not.toBeNull();
    expect(screen.queryByText("Which framework?")).not.toBeNull();

    const fieldset = container.querySelector("fieldset");
    expect(fieldset).not.toBeNull();
    expect(fieldset?.disabled).toBe(true);

    const dismiss = screen.getByRole("button", {
      name: "بستن پرسش‌نامه",
    }) as HTMLButtonElement;
    expect(dismiss.disabled).toBe(true);

    const previous = screen.getByRole("button", { name: "قبلی" });
    expect(previous.parentElement?.getAttribute("dir")).toBe("rtl");
    expect(previous.parentElement?.firstElementChild).toBe(previous);
    expect(previous.parentElement?.classList.contains("justify-start")).toBe(
      true,
    );
    expect(screen.getByRole("button", { name: "ارسال پاسخ‌ها" })).toBeTruthy();
  });
});
