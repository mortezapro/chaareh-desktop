import { expect } from "@playwright/test";
import { test } from "./helpers/test_helper";

test("delete custom provider should not freeze", async ({ po }) => {
  await po.navigation.goToSettingsTab();
  await po.page
    .getByRole("button", { name: "ارائه‌دهندگان مدل", exact: true })
    .press("Enter");
  await po.page
    .getByText("ارائه دهنده سفارشی را اضافه کنید", { exact: true })
    .evaluate((element) => (element as HTMLElement).click());
  const createDialog = po.page.getByRole("dialog");
  await createDialog.locator("#id").fill("delete-provider-test");
  await createDialog.locator("#name").fill("Delete provider test");
  await createDialog
    .locator("#apiBaseUrl")
    .fill(`http://localhost:${po.fakeLlmPort}/v1`);
  const submit = createDialog.locator('button[type="submit"]');
  await expect(submit).toBeEnabled();
  await submit.press("Enter");
  await expect(createDialog).toBeHidden();
  await expect(
    po.page.getByRole("heading", { name: "Delete provider test" }),
  ).toBeVisible();
  await po.page.getByTestId("delete-custom-provider").press("Enter");
  await po.page
    .getByRole("alertdialog")
    .getByRole("button", { name: "حذف ارائه دهنده" })
    .press("Enter");
  await expect(po.page.getByRole("alertdialog")).toBeHidden();
  await expect(
    po.page.getByRole("heading", { name: "Delete provider test" }),
  ).toHaveCount(0);
  // Make sure UI hasn't freezed
  await po.navigation.goToAppsTab();
});
