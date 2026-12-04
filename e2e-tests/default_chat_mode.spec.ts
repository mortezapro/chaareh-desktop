import { expect } from "@playwright/test";
import { test } from "./helpers/test_helper";

test("default chat mode - new chats inherit Agent mode", async ({ po }) => {
  await po.setUp();
  await po.importApp("minimal");
  await po.chatActions.clickNewChat();

  await expect(po.page.getByTestId("chat-mode-selector")).toHaveAttribute(
    "aria-label",
    "حالت گفت‌وگو: عامل",
  );
  const chatId = Number(new URL(po.page.url()).searchParams.get("id"));
  expect(chatId).toBeGreaterThan(0);
  await expect
    .poll(() =>
      po.page.evaluate(async (id) => {
        const chat = await (window as any).electron.ipcRenderer.invoke(
          "get-chat",
          id,
        );
        return chat.chatMode;
      }, chatId),
    )
    // A null override is the stored contract for inheriting the default mode.
    .toBeNull();
});
