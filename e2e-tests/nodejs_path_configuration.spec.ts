import path from "node:path";
import { expect } from "@playwright/test";
import * as eph from "electron-playwright-helpers";
import { test, Timeout, type PageObject } from "./helpers/test_helper";

const nodeDirectory = path.dirname(process.execPath);

async function selectCustomNode(po: PageObject) {
  await po.setUp();
  await po.navigation.goToSettingsTab();
  await eph.stubDialog(po.electronApp, "showOpenDialog", {
    filePaths: [nodeDirectory],
  });
  await po.page
    .getByRole("button", { name: "برای Node.js مرور کنید", exact: true })
    .press("Enter");
  await expect
    .poll(() => po.settings.recordSettings().customNodePath, {
      timeout: Timeout.MEDIUM,
    })
    .toBe(nodeDirectory);
  await expect(po.page.getByText(nodeDirectory, { exact: true })).toBeVisible();
}

test.describe("پیکربندی مسیر Node.js", () => {
  test("should browse and persist custom Node.js path", async ({ po }) => {
    await selectCustomNode(po);
    await expect(
      po.page.getByRole("button", {
        name: "بازنشانی به حالت پیش فرض",
        exact: true,
      }),
    ).toBeVisible();
  });

  test("should reset custom path to system default", async ({ po }) => {
    await selectCustomNode(po);
    await po.page
      .getByRole("button", { name: "بازنشانی به حالت پیش فرض", exact: true })
      .press("Enter");
    await expect
      .poll(() => po.settings.recordSettings().customNodePath)
      .toBeNull();
    await expect(
      po.page.getByText("مسیر سیستم:", { exact: true }),
    ).toBeVisible();
    await expect(
      po.page.getByRole("button", {
        name: "بازنشانی به حالت پیش فرض",
        exact: true,
      }),
    ).toBeHidden();
  });

  test("should validate the selected Node.js runtime", async ({ po }) => {
    await selectCustomNode(po);
    await expect(
      po.page.getByText("نود به‌درستی پیکربندی شده و آمادهٔ استفاده است.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: Timeout.MEDIUM });
  });
});
