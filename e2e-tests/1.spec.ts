import { expect } from "@playwright/test";
import { test } from "./helpers/test_helper";

test("renders the first page", async ({ electronApp }) => {
  const windowsVisible = await electronApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => window.isVisible()),
  );
  const shouldHideWindow =
    (process.env.chareh_E2E_HIDE_WINDOWS ??
      (process.platform === "win32" ? "1" : "0")) === "1";
  expect(windowsVisible).toEqual([!shouldHideWindow]);
  const page = await electronApp.firstWindow();
  await expect(page.locator("html")).toHaveAttribute("lang", "fa");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "شروع کار با چاره",
  );
});
