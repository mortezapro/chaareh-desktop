import { test } from "./helpers/test_helper";
import { expect } from "@playwright/test";

test("create and edit prompt", async ({ po }) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page
    .getByRole("tab", { name: "پرامپت‌ها", exact: true })
    .press("Enter");
  await po.promptLibrary.createPrompt({
    title: "title1",
    description: "desc",
    content: "prompt1content",
  });

  // Wait for prompt card to be fully rendered
  const promptCard = po.page.getByTestId("library-prompt-card");
  await expect(promptCard).toBeVisible();
  await expect(
    promptCard.getByRole("heading", { name: "title1" }),
  ).toBeVisible();
  await expect(promptCard).toContainText("desc");
  await expect(promptCard).toContainText("prompt1content");

  await po.page.getByTestId("edit-prompt-button").press("Enter");
  await po.page
    .getByRole("dialog", { name: "ویرایش پرامپت", exact: true })
    .getByPlaceholder("محتوا", { exact: true })
    .fill("prompt1content-edited");
  await po.page
    .getByRole("button", { name: "ذخیره", exact: true })
    .press("Enter");

  // Verify edited content is displayed
  await expect(promptCard).toBeVisible();
  await expect(
    promptCard.getByRole("heading", { name: "title1" }),
  ).toBeVisible();
  await expect(promptCard).toContainText("desc");
  await expect(promptCard).toContainText("prompt1content-edited");
});

test("delete prompt", async ({ po }) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page
    .getByRole("tab", { name: "پرامپت‌ها", exact: true })
    .press("Enter");
  await po.promptLibrary.createPrompt({
    title: "title1",
    description: "desc",
    content: "prompt1content",
  });

  await po.page.getByTestId("delete-prompt-button").press("Enter");
  await po.page
    .getByRole("button", { name: "حذف کنید", exact: true })
    .press("Enter");

  await expect(po.page.getByTestId("library-prompt-card")).not.toBeVisible();
});

test("use prompt", async ({ po }) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page
    .getByRole("tab", { name: "پرامپت‌ها", exact: true })
    .press("Enter");
  await po.promptLibrary.createPrompt({
    title: "title1",
    description: "desc",
    content: "prompt1content",
  });

  await po.navigation.goToAppsTab();
  await po.chatActions.getChatInput().press("Enter");
  await po.chatActions.getChatInput().fill("[dump] @");
  await po.page
    .getByRole("menuitem", { name: "Choose title1" })
    .click({ force: true });
  await expect(po.chatActions.getChatInput()).toContainText("title1");
  await po.page
    .getByRole("button", { name: /^(ارسال پیام|بفرست)$/ })
    .press("Enter");
  await po.chatActions.waitForChatCompletion();

  await po.snapshotServerDump("last-message");
});

test("slash menu shows skills and selecting one inserts command", async ({
  po,
}) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page
    .getByRole("tab", { name: "پرامپت‌ها", exact: true })
    .press("Enter");
  await po.promptLibrary.createPrompt({
    title: "E2E Test Skill",
    description: "desc",
    content: "Run the E2E test skill content.",
    slug: "e2e-test-skill",
  });

  await po.navigation.goToAppsTab();
  const chatInput = po.chatActions.getChatInput();
  await chatInput.press("Enter");
  await chatInput.fill("/");

  const skillsMenu = po.page.locator('[data-mentions-menu="true"]');
  await expect(skillsMenu).toBeVisible();
  await expect(skillsMenu).toContainText("e2e-test-skill");
  await expect(skillsMenu).toContainText("Skill");

  await skillsMenu.getByText("e2e-test-skill").press("Enter");
  await expect(chatInput).toContainText("/e2e-test-skill");
});

test("slash command is expanded to prompt content in message", async ({
  po,
}) => {
  await po.setUp();
  await po.navigation.goToLibraryTab();
  await po.page
    .getByRole("tab", { name: "پرامپت‌ها", exact: true })
    .press("Enter");
  await po.promptLibrary.createPrompt({
    title: "Webapp Testing Skill",
    description: "E2E testing helper",
    content: "Run comprehensive E2E tests for the login and signup flows.",
    slug: "webapp-testing",
  });

  await po.navigation.goToAppsTab();
  const chatInput = po.chatActions.getChatInput();
  await chatInput.press("Enter");
  await chatInput.fill("[dump] /webapp-testing for the new feature");
  await po.page
    .getByRole("button", { name: /^(ارسال پیام|بفرست)$/ })
    .press("Enter");
  await po.chatActions.waitForChatCompletion();

  await po.snapshotServerDump("all-messages");
});
