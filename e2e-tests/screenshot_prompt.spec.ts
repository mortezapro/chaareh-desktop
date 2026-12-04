import { expect, type ElectronApplication } from "@playwright/test";
import { test } from "./helpers/test_helper";

async function recordSupportUrls(electronApp: ElectronApplication) {
  await electronApp.evaluate(({ ipcMain }) => {
    (globalThis as any).__supportUrls = [];
    ipcMain.removeHandler("open-external-url");
    ipcMain.handle("open-external-url", (_event, url: string) => {
      (globalThis as any).__supportUrls.push(url);
    });
  });
}

test("help opens the support portal after dismissing and reopening", async ({
  po,
}) => {
  await po.setUp();
  await recordSupportUrls(po.electronApp);
  const help = po.page.getByRole("button", { name: "راهنما", exact: true });
  await help.press("Enter");
  const dialog = po.page.getByRole("dialog", {
    name: "به کمک نیاز دارید؟",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await po.page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await help.press("Enter");
  await dialog
    .getByRole("button", { name: "ثبت درخواست پشتیبانی" })
    .press("Enter");
  await expect
    .poll(() =>
      po.electronApp.evaluate(() => (globalThis as any).__supportUrls),
    )
    .toEqual(["https://panel.chaareh.com/support"]);
});

test("help from an active chat opens Telegram without uploading chat content", async ({
  po,
}) => {
  await po.setUp({ autoApprove: true });
  await po.sendPrompt("private chat content");
  await recordSupportUrls(po.electronApp);
  await po.page
    .getByRole("button", { name: "راهنما", exact: true })
    .press("Enter");
  await po.page
    .getByRole("dialog")
    .getByRole("button", { name: "ارتباط در تلگرام" })
    .press("Enter");
  await expect
    .poll(() =>
      po.electronApp.evaluate(() => (globalThis as any).__supportUrls),
    )
    .toEqual(["https://t.me/mortezagoodarzi1"]);
});
