import { expect } from "@playwright/test";
import type { PageObject } from "./test_helper";

export async function createEditableProvider(po: PageObject) {
  await po.setUp();
  await po.navigation.goToSettingsTab();
  await po.page
    .getByRole("button", { name: "ارائه‌دهندگان مدل", exact: true })
    .press("Enter");
  await po.page
    .getByText("ارائه دهنده سفارشی را اضافه کنید", { exact: true })
    .evaluate((element) => (element as HTMLElement).click());
  const dialog = po.page.getByRole("dialog");
  await dialog.locator("#id").fill("editable-provider");
  await dialog.locator("#name").fill("Editable provider");
  await dialog
    .locator("#apiBaseUrl")
    .fill(`http://localhost:${po.fakeLlmPort}/v1`);
  await dialog.locator('button[type="submit"]').press("Enter");
  await expect(dialog).toBeHidden();
  const heading = po.page.getByRole("heading", { name: /^Editable provider/ });
  await expect(heading).toBeVisible();
  return heading;
}
