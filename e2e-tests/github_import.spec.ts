import fs from "node:fs";
import path from "node:path";

import { expect } from "@playwright/test";

import { test, Timeout, type PageObject } from "./helpers/test_helper";

async function expectImportedApp(po: PageObject, appName: string) {
  await expect(po.appManagement.getTitleBarAppNameButton()).toHaveAttribute(
    "data-app-name",
    appName,
    { timeout: Timeout.LONG },
  );
}

test("imports apps from the authenticated list and a GitHub URL", async ({
  po,
}) => {
  await po.setUp();
  await po.page
    .getByTestId("app-list-container")
    .getByRole("button", { name: "ایجاد پروژه", exact: true })
    .press("Enter");
  await po.page.getByRole("tab", { name: "گیت‌هاب من" }).press("Enter");
  await po.githubConnector.connect();

  const repoRow = po.page.getByTestId(
    "github-repo-row-testuser-existing-vite-app",
  );
  await expect(repoRow).toBeVisible({ timeout: Timeout.MEDIUM });
  await repoRow.getByRole("button", { name: "وارد کن" }).press("Enter");
  await expect(
    po.page.getByRole("dialog", { name: "پروژه‌ات را وارد کن" }),
  ).toBeHidden({
    timeout: Timeout.LONG,
  });
  await expectImportedApp(po, "existing-vite-app");

  const importedPath = await po.appManagement.getCurrentAppPath();
  await expect
    .poll(
      () => {
        const packageJson = path.join(importedPath, "package.json");
        return (
          fs.existsSync(packageJson) &&
          fs
            .readFileSync(packageJson, "utf8")
            .includes("chareh-local-component-tagger")
        );
      },
      { timeout: Timeout.LONG },
    )
    .toBe(true);

  await po.navigation.goToAppsTab();
  await po.page
    .getByTestId("app-list-container")
    .getByRole("button", { name: "ایجاد پروژه", exact: true })
    .press("Enter");
  await po.page.getByRole("tab", { name: "لینک گیت‌هاب" }).press("Enter");
  const urlPanel = po.page.getByLabel("لینک گیت‌هاب");
  const urlInput = urlPanel.getByPlaceholder(
    "https://github.com/user/repo.git",
  );
  const appNameInput = urlPanel.getByPlaceholder(
    "برای استفاده از نام مخزن، خالی بگذارید",
  );
  await urlInput.fill("https://github.com/testuser/existing-vite-app.git");
  await urlInput.blur();
  await expect(appNameInput).toHaveValue("existing-vite-app");
  await appNameInput.fill("github-url-e2e");
  await urlPanel
    .getByRole("button", { name: "وارد کن", exact: true })
    .press("Enter");
  await expect(
    po.page.getByRole("dialog", { name: "پروژه‌ات را وارد کن" }),
  ).toBeHidden({
    timeout: Timeout.LONG,
  });
  await expectImportedApp(po, "github-url-e2e");
});

test("uses a unique folder when a GitHub import destination already exists", async ({
  po,
}) => {
  await po.setUp();

  const appName = "existing-vite-app";
  const destinationPath = path.join(po.userDataDir, "chareh-apps", appName);
  const markerPath = path.join(destinationPath, "existing-file.txt");
  fs.mkdirSync(destinationPath, { recursive: true });
  fs.writeFileSync(markerPath, "do not overwrite");

  await po.page
    .getByTestId("app-list-container")
    .getByRole("button", { name: "ایجاد پروژه", exact: true })
    .press("Enter");
  await po.page.getByRole("tab", { name: "لینک گیت‌هاب" }).press("Enter");
  const urlPanel = po.page.getByLabel("لینک گیت‌هاب");
  const urlInput = urlPanel.getByPlaceholder(
    "https://github.com/user/repo.git",
  );
  const appNameInput = urlPanel.getByPlaceholder(
    "برای استفاده از نام مخزن، خالی بگذارید",
  );
  await urlInput.fill(`https://github.com/testuser/${appName}.git`);
  await urlInput.blur();
  await expect(appNameInput).toHaveValue(appName);

  await urlPanel
    .getByRole("button", { name: "وارد کن", exact: true })
    .press("Enter");

  await po.toastNotifications.waitForToastWithText(
    `${appName} با موفقیت به پوشه ${appName}-2 وارد شد زیرا نام پوشه اصلی قبلاً استفاده شده بود`,
    Timeout.LONG,
  );
  await expect(
    po.page.getByRole("dialog", { name: "پروژه‌ات را وارد کن" }),
  ).toBeHidden({
    timeout: Timeout.LONG,
  });
  await expectImportedApp(po, appName);
  expect(path.basename(await po.appManagement.getCurrentAppPath())).toBe(
    `${appName}-2`,
  );
  expect(fs.readFileSync(markerPath, "utf8")).toBe("do not overwrite");
});
