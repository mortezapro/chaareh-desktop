import { createEditableProvider } from "./helpers/custom-provider-settings";
import { test } from "./helpers/test_helper";
import { expect } from "@playwright/test";

test("can edit custom provider", async ({ po }) => {
  const providerHeading = await createEditableProvider(po);
  await providerHeading
    .locator("..")
    .getByTestId("edit-custom-provider")
    .press("Enter");
  await po.page.getByRole("textbox", { name: "نام نمایشی" }).clear();
  await po.page
    .getByRole("textbox", { name: "نام نمایشی" })
    .fill("Updated Test Provider");

  await po.page.getByRole("textbox", { name: "نشانی پایهٔ API" }).clear();
  await po.page
    .getByRole("textbox", { name: "نشانی پایهٔ API" })
    .fill("https://api.updated-test.com/v1");

  await po.page
    .getByRole("button", { name: "به‌روزرسانی ارائه‌دهنده" })
    .press("Enter");

  await expect(po.page.getByRole("dialog")).toBeHidden();
  await expect(
    po.page.getByRole("heading", {
      name: /^Updated Test Provider/,
    }),
  ).toBeVisible();
  await po.page
    .getByRole("heading", { name: /^Updated Test Provider/ })
    .locator("..")
    .getByTestId("edit-custom-provider")
    .press("Enter");
  const dialog = po.page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "نام نمایشی" })).toHaveValue(
    "Updated Test Provider",
  );
  await expect(
    dialog.getByRole("textbox", { name: "نشانی پایهٔ API" }),
  ).toHaveValue("https://api.updated-test.com/v1");
});
