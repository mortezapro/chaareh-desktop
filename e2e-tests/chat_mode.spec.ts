import { test } from "./helpers/test_helper";
import { expect } from "@playwright/test";

test("Agent mode stays consistent when switching between chats", async ({
  po,
}) => {
  await po.setUp({ autoApprove: true });
  await po.importApp("minimal");
  await po.sendPrompt("first chat setup");
  const firstId = new URL(po.page.url()).searchParams.get("id");
  await po.chatActions.clickNewChat();
  await po.sendPrompt("second chat setup");
  const secondId = new URL(po.page.url()).searchParams.get("id");
  expect(secondId).not.toBe(firstId);
  for (const [id, text] of [
    [firstId, "first chat setup"],
    [secondId, "second chat setup"],
  ]) {
    await po.page
      .getByTestId(`chat-tab-${id}`)
      .locator("button")
      .first()
      .press("Enter");
    await expect(
      po.page.getByTestId("messages-list").getByText(text!, { exact: true }),
    ).toBeVisible();
    await expect(po.page.getByTestId("chat-mode-selector")).toHaveAttribute(
      "aria-label",
      "حالت گفت‌وگو: عامل",
    );
    expect(new URL(po.page.url()).searchParams.get("id")).toBe(id);
  }
});
