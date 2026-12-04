import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import AccountPage from "./account";

afterEach(cleanup);

it.each([
  ["profile", "پروفایل من", "ذخیره تغییرات"],
  ["billing", "اشتراک و اعتبار", "مدیریت اشتراک"],
  ["settings", "تنظیمات حساب", "ذخیره تنظیمات"],
])(
  "renders the %s placeholder without enabling account changes",
  (section, title, action) => {
    render(<AccountPage section={section} />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.getByText(/این صفحه فعلاً پیش‌نمایش طراحی است/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: action }).hasAttribute("disabled"),
    ).toBe(true);
    for (const input of screen.queryAllByRole("textbox"))
      expect(input.hasAttribute("disabled")).toBe(true);
  },
);
