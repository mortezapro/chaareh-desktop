import { expect } from "@playwright/test";
import { test as testWithPo } from "./helpers/test_helper";

testWithPo("Azure provider settings UI", async ({ po }) => {
  await po.setUp();
  await po.navigation.goToSettingsTab();
  await po.page
    .getByRole("button", { name: "ارائه‌دهندگان مدل", exact: true })
    .press("Enter");

  // Look for Azure OpenAI in the provider list
  await expect(po.page.getByText("Azure OpenAI")).toBeVisible();

  // Navigate to Azure provider settings
  await po.page
    .getByRole("heading", { name: /^Azure OpenAI/ })
    .evaluate((element) => (element as HTMLElement).click());

  // Wait for Azure settings page to load
  await expect(
    po.page.getByRole("heading", {
      name: "پیکربندی Azure OpenAI",
      exact: true,
    }),
  ).toBeVisible();

  // Confirm the new configuration form is rendered
  await expect(
    po.page.getByText("پیکربندی Azure OpenAI لازم است"),
  ).toBeVisible();
  await expect(po.page.getByLabel("نام منبع")).toBeVisible();
  await expect(po.page.getByLabel("کلید API")).toBeVisible();
  await expect(
    po.page.getByRole("button", { name: "ذخیرهٔ تنظیمات" }),
  ).toBeVisible();

  // Environment variable helper section should still be available
  await expect(po.page.getByText("متغیرهای محیطی (اختیاری)")).toBeVisible();

  // FIX: disambiguate text matches to avoid strict mode violation
  await expect(
    po.page.getByText("AZURE_API_KEY", { exact: true }),
  ).toBeVisible();
  await expect(
    po.page.getByText("AZURE_RESOURCE_NAME", { exact: true }),
  ).toBeVisible();

  // Since no env vars are configured in the test run, both should read "تنظیم نشده است"
  await expect(
    po.page
      .getByTestId("azure-api-key-status")
      .getByText("تنظیم نشده", { exact: true }),
  ).toBeVisible();
  await expect(
    po.page
      .getByTestId("azure-resource-name-status")
      .getByText("تنظیم نشده", { exact: true }),
  ).toBeVisible();

  // The guidance text should explain precedence between saved settings and environment variables
  await expect(
    po.page.getByText(
      "مقادیر ذخیره‌شده در تنظیمات بر متغیرهای محیطی اولویت دارند.",
    ),
  ).toBeVisible();
});
