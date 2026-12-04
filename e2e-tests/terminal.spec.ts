import { expect, type Page } from "@playwright/test";
import { test, Timeout } from "./helpers/test_helper";

async function terminalText(page: Page) {
  return page.evaluate(() => {
    const terminal = (window as any).__chareh_TERMINAL__;
    if (!terminal) return "";
    const buffer = terminal.buffer.active;
    const lines: string[] = [];
    for (let index = 0; index < buffer.length; index++) {
      lines.push(buffer.getLine(index)?.translateToString(true) ?? "");
    }
    return lines.join("\n");
  });
}

test("in-chat terminal runs commands, reopens previous session, and exits from the banner", async ({
  po,
}) => {
  await po.page.evaluate(() => {
    (window as any).__chareh_E2E__ = true;
  });
  await po.setUp({ autoApprove: true });
  await po.importApp("minimal");

  const toggle = po.page.getByTestId("toggle-terminal-button");
  await expect(toggle).toBeVisible({ timeout: Timeout.MEDIUM });
  const toggleBox = await toggle.boundingBox();
  expect(toggleBox).not.toBeNull();
  await toggle.press("Enter");

  await expect(po.page.getByText("ترمینال", { exact: true })).toBeVisible({
    timeout: Timeout.MEDIUM,
  });
  const drawer = po.page.getByTestId("terminal-drawer");
  await expect(drawer).toBeVisible();
  const viewport =
    po.page.viewportSize() ??
    (await po.page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    })));
  // Wait for the slide-in animation before measuring the final bounds.
  await expect(async () => {
    const drawerBox = await drawer.boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(drawerBox!.y).toBeGreaterThanOrEqual(0);
    expect(drawerBox!.y).toBeLessThanOrEqual(toggleBox!.y);
    expect(drawerBox!.y + drawerBox!.height).toBeLessThanOrEqual(
      viewport.height + 1,
    );
  }).toPass({ timeout: Timeout.SHORT });
  await expect(po.page.getByTestId("terminal-xterm")).toBeVisible();

  await po.page.locator(".xterm-helper-textarea").focus();
  const output = "chareh-terminal-ok";
  await po.page.keyboard.type(`echo ${output}`);
  await po.page.keyboard.press("Enter");

  const outputLine = new RegExp(`^${output}\\s*$`, "m");
  await expect
    .poll(() => terminalText(po.page), { timeout: Timeout.MEDIUM })
    .toMatch(outputLine);

  await po.page.keyboard.press("Escape");
  await expect(po.page.getByText("ترمینال", { exact: true })).toBeVisible();

  await drawer.getByRole("button", { name: "بستن ترمینال" }).click();
  await expect(po.page.getByTestId("messages-list")).toBeVisible({
    timeout: Timeout.MEDIUM,
  });

  await toggle.click();
  await expect
    .poll(() => terminalText(po.page), { timeout: Timeout.MEDIUM })
    .toMatch(outputLine);
});
