import { expect } from "@playwright/test";
import type { PageObject } from "./page-objects";

// Current Persian project creation flow, independent of AI provider setup.
export async function createProductProject(
  po: PageObject,
  name: string,
  template: "next" | "react" = "next",
) {
  await po.navigation.goToTemplatesTab();
  const card = po.page.getByRole("heading", {
    name: template === "next" ? "قالب Next.js" : "React تایپ‌اسکریپت (Vite)",
    exact: true,
  });
  await card.click();
  await expect(() =>
    expect(po.settings.recordSettings().selectedTemplateId).toBe(template),
  ).toPass();
  await card
    .locator("../..")
    .getByRole("button", { name: "ساخت برنامه", exact: true })
    .click();
  const dialog = po.page.getByRole("dialog").filter({
    has: po.page.locator("#appName"),
  });
  await dialog.locator("#appName").fill(name);
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(po.appManagement.getTitleBarAppNameButton()).toHaveAttribute(
    "data-app-name",
    name,
  );
  return po.appManagement.getCurrentAppPath();
}
