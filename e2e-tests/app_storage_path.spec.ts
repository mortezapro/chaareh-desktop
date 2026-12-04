import fs from "fs";
import path from "path";
import { expect } from "@playwright/test";
import { test, Timeout } from "./helpers/test_helper";
import * as eph from "electron-playwright-helpers";

test("move app to a custom storage location", async ({ po }) => {
  await po.setUp();
  await po.importApp("minimal");
  await po.chatActions.waitForChatCompletion();

  const originalPath = await po.appManagement.getCurrentAppPath();

  await po.appManagement.getTitleBarAppNameButton().press("Enter");

  const newBasePath = path.join(po.userDataDir, "alt-app-storage");
  if (!fs.existsSync(newBasePath)) {
    fs.mkdirSync(newBasePath, { recursive: true });
  }

  // Stub the file dialog to return the new base path BEFORE clicking the button
  await eph.stubDialog(po.electronApp, "showOpenDialog", {
    filePaths: [newBasePath],
  });

  // Click the overflow menu and then "Move folder"
  await po.page.getByTestId("app-details-more-options-button").press("Enter");
  await po.page
    .getByRole("button", { name: "انتقال پوشه", exact: true })
    .press("Enter");

  // Wait for the dialog to be visible and click "انتخاب پوشه" button
  const selectFolderButton = po.page
    .getByRole("dialog")
    .getByRole("button", { name: "انتخاب پوشه", exact: true });
  await expect(selectFolderButton).toBeVisible();
  await selectFolderButton.press("Enter");

  // Wait for the move operation to complete (button shows "Moving..." then dialog closes)
  await expect(selectFolderButton).not.toBeVisible({ timeout: Timeout.MEDIUM });

  const newAppPath = path.join(newBasePath, path.basename(originalPath));

  await expect(async () => {
    expect(fs.existsSync(newAppPath)).toBe(true);
    expect(fs.existsSync(originalPath)).toBe(false);
    await expect(
      po.page.getByText(newAppPath, { exact: true }).first(),
    ).toBeVisible();
  }).toPass();
});
