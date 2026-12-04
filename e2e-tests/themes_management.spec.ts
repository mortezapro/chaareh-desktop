import { test } from "./helpers/test_helper";
import { expect } from "@playwright/test";

test("themes management - CRUD operations", async ({ po }) => {
  await po.setUp();

  // Navigate to Themes page via Library sidebar
  await po.navigation.goToLibraryTab();
  await po.page.getByRole("tab", { name: "پوسته‌ها" }).press("Enter");
  await expect(po.page.getByRole("heading", { name: "منابع" })).toBeVisible();

  // Verify no themes exist initially
  await expect(po.page.getByTestId("library-theme-card")).toHaveCount(0);

  // === CREATE ===
  // Click New Theme button
  await po.page
    .getByRole("tabpanel", { name: "پوسته‌ها", exact: true })
    .getByRole("button", { name: "بساز", exact: true })
    .press("Enter");
  await po.page.getByRole("menuitem", { name: "ساخت پوسته" }).press("Enter");

  // Wait for dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ساخت پوسته سفارشی"),
  ).toBeVisible();

  // Switch to Manual tab
  await po.page.getByRole("tab", { name: "پیکربندی دستی" }).press("Enter");

  // Fill in manual configuration form
  await po.page.locator("#manual-name").fill("My Test Theme");
  await po.page.locator("#manual-description").fill("A test theme description");
  await po.page
    .locator("#manual-prompt")
    .fill("Use blue colors and modern styling");

  // Save the theme
  await po.page.getByRole("button", { name: "ذخیره پوسته" }).press("Enter");

  // Verify dialog closes and theme card appears
  await expect(po.page.getByRole("dialog")).not.toBeVisible();
  await expect(po.page.getByTestId("library-theme-card")).toBeVisible();
  await expect(po.page.getByText("My Test Theme")).toBeVisible();
  await expect(po.page.getByText("A test theme description")).toBeVisible();

  // === UPDATE ===
  // Click edit button on the theme card
  await po.page.getByTestId("edit-theme-button").press("Enter");

  // Wait for edit dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ویرایش پوسته"),
  ).toBeVisible();

  // Update the theme details (edit dialog uses different input IDs)
  await po.page.getByRole("dialog").getByLabel("نام پوسته").clear();
  await po.page
    .getByRole("dialog")
    .getByLabel("نام پوسته")
    .fill("Updated Theme");
  await po.page
    .getByRole("dialog")
    .getByLabel("توضیحات (اختیاری)")
    .fill("Updated description");
  await po.page.getByRole("dialog").getByLabel("پرامپت پوسته").clear();
  await po.page
    .getByRole("dialog")
    .getByLabel("پرامپت پوسته")
    .fill("Updated prompt content");

  // Save changes
  await po.page.getByRole("button", { name: "ذخیره" }).press("Enter");

  // Verify dialog closes and updated content appears
  await expect(po.page.getByRole("dialog")).not.toBeVisible();
  await expect(po.page.getByText("Updated Theme")).toBeVisible();
  await expect(po.page.getByText("Updated description")).toBeVisible();
  await expect(po.page.getByText("Updated prompt content")).toBeVisible();

  // Verify old name is gone
  await expect(po.page.getByText("My Test Theme")).not.toBeVisible();

  // === DELETE ===
  // Click delete button on the theme card
  await po.page.getByTestId("delete-prompt-button").press("Enter");

  // Verify delete confirmation dialog appears
  await expect(po.page.getByRole("alertdialog")).toBeVisible();
  await expect(po.page.getByText("حذف پوسته")).toBeVisible();
  await expect(
    po.page.getByRole("alertdialog").getByText(/"Updated Theme" را حذف کنید/),
  ).toBeVisible();

  // Confirm deletion
  await po.page.getByRole("button", { name: "حذف" }).press("Enter");

  // Verify dialog closes and theme is removed
  await expect(po.page.getByRole("alertdialog")).not.toBeVisible();
  await expect(po.page.getByText("Updated Theme")).not.toBeVisible();

  await expect(po.page.getByTestId("library-theme-card")).toHaveCount(0);
});

test("themes management - built-in theme can be copied and edited", async ({
  po,
}) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page.getByRole("tab", { name: "پوسته‌ها" }).press("Enter");

  const materialTheme = po.page.getByTestId("built-in-theme-card-material-3");
  await expect(materialTheme).toBeVisible();
  await materialTheme
    .getByRole("button", { name: "کپی و ویرایش" })
    .press("Enter");

  const dialog = po.page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "پیکربندی دستی" }).press("Enter");
  await expect(dialog.locator("#manual-name")).toHaveValue(
    "تم Material Design 3 Copy",
  );
  await expect(dialog.locator("#manual-prompt")).toHaveValue(
    /Material Design 3/,
  );
});

test("library themes filter shows built-in themes and opens an editable copy", async ({
  po,
}) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();

  await po.page
    .getByRole("tab", { name: "پوسته‌ها", exact: true })
    .press("Enter");
  const fluentTheme = po.page.getByTestId("built-in-theme-card-fluent-2");
  await expect(fluentTheme).toBeVisible();
  await fluentTheme
    .getByRole("button", { name: "کپی و ویرایش" })
    .press("Enter");

  const dialog = po.page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "پیکربندی دستی" }).press("Enter");
  await expect(dialog.locator("#manual-name")).toHaveValue("تم Fluent 2 Copy");
});

test("themes management - create theme from chat input", async ({ po }) => {
  await po.setUp();

  // Open the auxiliary actions menu
  await po.chatActions
    .getHomeChatInputContainer()
    .getByTestId("auxiliary-actions-menu")
    .press("Enter");

  // Hover over Themes submenu
  await po.page.getByRole("menuitem", { name: "پوسته‌ها" }).press("Enter");

  // Click "New Theme" option
  await po.page.getByRole("menuitem", { name: "پوستهٔ جدید" }).press("Enter");

  // Wait for dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ساخت پوسته سفارشی"),
  ).toBeVisible();

  // Switch to Manual tab (AI tab is now default)
  await po.page.getByRole("tab", { name: "پیکربندی دستی" }).press("Enter");

  // Fill in manual configuration form
  await po.page.locator("#manual-name").fill("Chat Input Theme");
  await po.page.locator("#manual-description").fill("Created from chat input");
  await po.page
    .locator("#manual-prompt")
    .fill("Use dark mode with purple accents");

  // Save the theme
  await po.page.getByRole("button", { name: "ذخیره پوسته" }).press("Enter");

  // Verify dialog closes
  await expect(po.page.getByRole("dialog")).not.toBeVisible();

  // Verify the newly created theme is auto-selected
  // Re-open the menu to verify
  await po.chatActions
    .getHomeChatInputContainer()
    .getByTestId("auxiliary-actions-menu")
    .press("Enter");
  await po.page.getByRole("menuitem", { name: "پوسته‌ها" }).press("Enter");

  // The custom theme should be visible and selected (has bg-primary class)
  await expect(po.page.getByTestId("theme-option-custom:1")).toHaveClass(
    /bg-primary/,
  );
});

test("themes management - AI generator image upload limit", async ({ po }) => {
  await po.setUpcharehPro();

  // Navigate to Themes page via Library sidebar
  await po.navigation.goToLibraryTab();
  await po.page.getByRole("tab", { name: "پوسته‌ها" }).press("Enter");
  await expect(po.page.getByRole("heading", { name: "منابع" })).toBeVisible();

  // Click New Theme button
  await po.page
    .getByRole("tabpanel", { name: "پوسته‌ها", exact: true })
    .getByRole("button", { name: "بساز", exact: true })
    .press("Enter");
  await po.page.getByRole("menuitem", { name: "ساخت پوسته" }).press("Enter");

  // Wait for dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ساخت پوسته سفارشی"),
  ).toBeVisible();

  // Verify AI-Powered Generator tab is active by default
  const aiTab = po.page.getByRole("tab", {
    name: "تولیدکننده مبتنی بر هوش مصنوعی",
  });
  await expect(aiTab).toHaveAttribute("aria-selected", "true");

  // Verify upload area is visible
  const uploadArea = po.page.getByText("برای بارگذاری تصویرها کلیک کنید");
  await expect(uploadArea).toBeVisible();

  // Set up file chooser listener BEFORE clicking the upload area
  const fileChooserPromise = po.page.waitForEvent("filechooser");

  // Click the upload area to trigger file picker
  await uploadArea.click();

  // Handle the file chooser dialog - select the same image 7 times (exceeds 5 limit)
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles([
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
    "e2e-tests/fixtures/images/logo.png",
  ]);

  // Verify that only 5 images were uploaded (max limit)
  await expect(po.page.getByText("5 / 5 images")).toBeVisible();
  await expect(po.page.getByText("Maximum reached")).toBeVisible();

  // Verify error toast appeared about skipped images
  await expect(po.page.getByText(/files? (was|were) skipped/)).toBeVisible();
});

test("themes management - AI generator flow", async ({ po }) => {
  await po.setUp();

  // Navigate to Themes page via Library sidebar
  await po.navigation.goToLibraryTab();
  await po.page.getByRole("tab", { name: "پوسته‌ها" }).press("Enter");
  await expect(po.page.getByRole("heading", { name: "منابع" })).toBeVisible();

  // Verify no themes exist initially
  await expect(po.page.getByTestId("library-theme-card")).toHaveCount(0);

  // Click New Theme button
  await po.page
    .getByRole("tabpanel", { name: "پوسته‌ها", exact: true })
    .getByRole("button", { name: "بساز", exact: true })
    .press("Enter");
  await po.page.getByRole("menuitem", { name: "ساخت پوسته" }).press("Enter");

  // Wait for dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ساخت پوسته سفارشی"),
  ).toBeVisible();

  // Verify AI-Powered Generator tab is active by default
  const aiTab = po.page.getByRole("tab", {
    name: "تولیدکننده مبتنی بر هوش مصنوعی",
  });
  await expect(aiTab).toHaveAttribute("aria-selected", "true");

  // Verify upload area is visible
  const uploadArea = po.page.getByText("برای بارگذاری تصویرها کلیک کنید");
  await expect(uploadArea).toBeVisible();

  // Verify Generate button is disabled before uploading images
  const generateButton = po.page.getByRole("button", {
    name: "تولید پرامپت پوسته",
  });
  await expect(generateButton).toBeDisabled();

  // Fill in theme details
  await po.page.locator("#ai-name").fill("AI Generated Theme");
  await po.page.locator("#ai-description").fill("Created via AI generator");

  // Upload an image
  const fileChooserPromise = po.page.waitForEvent("filechooser");
  await uploadArea.click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(["e2e-tests/fixtures/images/logo.png"]);

  // Verify image counter shows 1 image
  await expect(po.page.getByText("1 / 5 images")).toBeVisible();

  // Verify Generate button is now enabled
  await expect(generateButton).toBeEnabled();

  // Click Generate to get mock theme prompt (test mode returns mock response)
  await generateButton.press("Enter");

  // Wait for generation to complete - the generated prompt textarea should appear
  await expect(po.page.locator("#ai-prompt")).toBeVisible({ timeout: 10000 });

  // Verify the mock theme content is displayed
  await expect(po.page.getByText("Test Mode Theme")).toBeVisible();

  // Save the theme
  await po.page.getByRole("button", { name: "ذخیره پوسته" }).press("Enter");

  // Verify dialog closes and theme card appears
  await expect(po.page.getByRole("dialog")).not.toBeVisible();
  await expect(po.page.getByTestId("library-theme-card")).toBeVisible();
  await expect(po.page.getByText("AI Generated Theme")).toBeVisible();
  await expect(po.page.getByText("Created via AI generator")).toBeVisible();
});

test("themes management - AI generator from website URL", async ({ po }) => {
  await po.setUpcharehPro();

  // Navigate to Themes page via Library sidebar
  await po.navigation.goToLibraryTab();
  await po.page.getByRole("tab", { name: "پوسته‌ها" }).press("Enter");
  await expect(po.page.getByRole("heading", { name: "منابع" })).toBeVisible();

  // Click New Theme button
  await po.page
    .getByRole("tabpanel", { name: "پوسته‌ها", exact: true })
    .getByRole("button", { name: "بساز", exact: true })
    .press("Enter");
  await po.page.getByRole("menuitem", { name: "ساخت پوسته" }).press("Enter");

  // Wait for dialog to open
  await expect(
    po.page.getByRole("dialog").getByText("ساخت پوسته سفارشی"),
  ).toBeVisible();

  // Verify AI-Powered Generator tab is active by default
  const aiTab = po.page.getByRole("tab", {
    name: "تولیدکننده مبتنی بر هوش مصنوعی",
  });
  await expect(aiTab).toHaveAttribute("aria-selected", "true");

  // Switch to Website URL input source
  await po.page.getByRole("button", { name: "نشانی وب‌سایت" }).press("Enter");

  // Verify URL input is visible
  const urlInput = po.page.getByLabel("نشانی وب‌سایت");
  await expect(urlInput).toBeVisible();

  // Verify Generate button is disabled before entering URL
  const generateButton = po.page.getByRole("button", {
    name: "تولید پرامپت پوسته",
  });
  await expect(generateButton).toBeDisabled();

  // Fill in theme details
  await po.page.locator("#ai-name").fill("Website Theme");
  await po.page.locator("#ai-description").fill("Generated from website");

  // Enter a website URL
  await urlInput.fill("https://example.com");

  // Verify Generate button is now enabled
  await expect(generateButton).toBeEnabled();

  // Click Generate to get mock theme prompt (test mode returns mock response)
  await generateButton.press("Enter");

  // Wait for generation to complete - the generated prompt textarea should appear
  await expect(po.page.locator("#ai-prompt")).toBeVisible({ timeout: 10000 });

  // Verify the mock theme content is displayed (URL-specific mock)
  await expect(po.page.getByText("Test Mode Theme (from URL)")).toBeVisible();

  // Save the theme
  await po.page.getByRole("button", { name: "ذخیره پوسته" }).press("Enter");

  // Verify dialog closes and theme card appears
  await expect(po.page.getByRole("dialog")).not.toBeVisible();
  const themeCard = po.page.getByTestId("library-theme-card");
  await expect(themeCard).toBeVisible();
  await expect(themeCard.getByText("Website Theme")).toBeVisible();
  await expect(themeCard.getByText("Generated from website")).toBeVisible();
});
