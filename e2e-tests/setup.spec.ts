import { testWithConfig, type PageObject } from "./helpers/test_helper";
import { expect } from "@playwright/test";

const testSetup = testWithConfig({
  showSetupScreen: true,
});

testSetup("setup ai provider", async ({ po }) => {
  const dialog = await openAiSetupDialog(po);
  const providerButtons = dialog.locator(".grid").getByRole("button");

  await expect(providerButtons.nth(0)).toHaveAccessibleName(/OpenRouter/);
  await expect(providerButtons.nth(1)).toHaveAccessibleName(/Google/);

  await dialog.getByRole("button", { name: /Google/ }).press("Enter");
  await expect(
    po.page.getByRole("heading", { name: "پیکربندی Google" }),
  ).toBeVisible();

  await po.page.getByRole("button", { name: "به عقب برگرد" }).press("Enter");
  await openAiSetupDialog(po);
  await po.page.getByRole("button", { name: /OpenRouter/ }).press("Enter");
  await expect(
    po.page.getByRole("heading", { name: "پیکربندی OpenRouter" }),
  ).toBeVisible();

  await po.page.getByRole("button", { name: "به عقب برگرد" }).press("Enter");
  await openAiSetupDialog(po);
  await po.page.getByRole("button", { name: "Other providers" }).press("Enter");
  await expect(
    po.page.getByRole("heading", { level: 1, name: "تنظیمات" }),
  ).toBeVisible();
});

async function openAiSetupDialog(po: PageObject) {
  await po.chatActions.getChatInput().fill("Build a todo app");
  await po.chatActions
    .getHomeChatInputContainer()
    .getByRole("button", { name: /^(ارسال پیام|بفرست)$/ })
    .press("Enter");
  const dialog = po.page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Google/ })).toBeVisible();
  return dialog;
}
