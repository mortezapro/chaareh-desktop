import { expect } from "@playwright/test";
import { testWithConfig, Timeout } from "./helpers/test_helper";

const testWithRealCatalog = testWithConfig({
  preLaunchHook: async () => {
    process.env.chareh_LANGUAGE_MODEL_CATALOG_URL =
      "https://api.chareh.sh/v1/language-model-catalog";
  },
  postLaunchHook: async () => {
    delete process.env.chareh_LANGUAGE_MODEL_CATALOG_URL;
  },
});

testWithRealCatalog.skip(
  process.env.chareh_E2E_REAL_CATALOG !== "1",
  "این آزمون به سرویس واقعی فهرست مدل‌ها نیاز دارد.",
);

testWithRealCatalog(
  "dynamic models - loads real catalog from api.chareh.sh",
  async ({ po }) => {
    await po.setUp();

    // Open model picker and wait for providers to load from real API
    await po.page.getByTestId("model-picker").click();

    // Wait for loading to finish (real API may take a moment)
    await expect(po.page.getByText("در حال بارگیری مدل‌ها…")).not.toBeVisible({
      timeout: Timeout.MEDIUM,
    });

    await po.page
      .getByRole("menuitem", {
        name: /^همهٔ مدل‌ها$/,
      })
      .first()
      .click();

    // Primary-provider models are flattened into price tiers in the catalog.
    await expect(
      po.page.locator('[data-model-provider="openai"]').first(),
    ).toBeVisible({ timeout: Timeout.SHORT });
    await expect(
      po.page.locator('[data-model-provider="anthropic"]').first(),
    ).toBeVisible({ timeout: Timeout.SHORT });

    // Close the model picker
    await po.page.keyboard.press("Escape");

    // Navigate to Themes and verify theme generation model options from real API
    await po.navigation.goToLibraryTab();
    await po.page.getByRole("tab", { name: "پوسته‌ها" }).click();
    await po.page.getByRole("button", { name: "بساز" }).click();
    await po.page.getByRole("menuitem", { name: "ساخت پوسته" }).click();
    await expect(
      po.page
        .getByRole("dialog")
        .getByRole("heading", { name: "ساخت پوسته سفارشی" }),
    ).toBeVisible();

    // Verify the "انتخاب مدل" label is visible and at least one model
    // option button is rendered from the real catalog
    const dialog = po.page.getByRole("dialog");
    await expect(dialog.getByText("انتخاب مدل")).toBeVisible({
      timeout: Timeout.MEDIUM,
    });
    // The real catalog provides 3 theme generation model options;
    // verify at least one is rendered as a button after the label
    await expect(dialog.getByText("تولید پرامپت پوسته")).toBeVisible();
  },
);
