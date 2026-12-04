import { test, Timeout } from "./helpers/test_helper";
import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";

test("concurrent chat", async ({ po }) => {
  await po.setUp();
  await po.importApp("minimal");
  await po.chatActions.waitForChatCompletion();
  await po.previewPanel.expectPreviewIframeIsVisible(Timeout.EXTRA_LONG);
  const appPath = await po.appManagement.getCurrentAppPath();
  await po.appManagement.configureGitUser();
  if (
    execFileSync("git", ["status", "--short"], {
      cwd: appPath,
      encoding: "utf8",
    }).trim()
  ) {
    execFileSync("git", ["add", "--all"], { cwd: appPath });
    execFileSync("git", ["commit", "-m", "E2E concurrent chat baseline"], {
      cwd: appPath,
    });
  }
  await po.chatActions.clickNewChat();
  await po.sendPrompt("tc=chat1 [sleep=long]", {
    skipWaitForCompletion: true,
  });
  await expect
    .poll(() => new URL(po.page.url()).searchParams.get("id"))
    .not.toBeNull();
  const chat1Id = new URL(po.page.url()).searchParams.get("id");
  expect(chat1Id).not.toBeNull();

  await po.chatActions.clickNewChat();
  await po.sendPrompt("tc=chat2");
  await po.snapshotMessages();

  // The background turn may complete before the foreground chat settles, but
  // both chat tabs must remain independently selectable.
  const chat1Tab = po.page
    .getByTestId(`chat-tab-${chat1Id}`)
    .locator("button")
    .first();
  await expect(chat1Tab).toBeVisible();
  await chat1Tab.press("Enter");
  await po.chatActions.waitForChatCompletion({ timeout: Timeout.EXTRA_LONG });
  await po.snapshotMessages();
});
