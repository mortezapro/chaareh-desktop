/**
 * Page object for navigation between tabs and pages.
 * Handles tab navigation and back button.
 */

import { Page, expect } from "@playwright/test";
import { Timeout } from "../../constants";

export class Navigation {
  constructor(public page: Page) {}

  async goToSettingsTab() {
    await this.page
      .getByRole("button", { name: "تنظیمات", exact: true })
      .click();
  }

  async goToLibraryTab() {
    await this.page
      .getByRole("button", { name: "ابزارها", exact: true })
      .click();
    await this.page
      .getByRole("menuitem", { name: "منابع", exact: true })
      .click();
  }

  async goToAppsTab() {
    const appsLink = this.page.getByTitle("پروژه‌ها", { exact: true });
    await expect(appsLink).toBeVisible({ timeout: 60000 });
    await appsLink.click();
    await expect(async () => {
      const isAppsLandingVisible = await this.page
        .getByRole("heading", { name: "شروع کار با چاره" })
        .isVisible({ timeout: 500 })
        .catch(() => false);
      const isAppListVisible = await this.page
        .getByRole("button", { name: "ایجاد پروژه" })
        .isVisible({ timeout: 500 })
        .catch(() => false);

      expect(isAppsLandingVisible || isAppListVisible).toBe(true);
    }).toPass({ timeout: Timeout.MEDIUM });
  }

  async goToChatTab() {
    if (await this.chatInputVisible()) return;
    await this.openAppsPane();
    if (await this.appListVisible()) {
      await this.openFirstAppViaList();
    } else {
      await this.openFirstChatOrCreateNew();
    }
    await this.waitForChatInput();
  }

  private async chatInputVisible() {
    return this.page.getByTestId("chat-input-container").isVisible();
  }

  private async openAppsPane() {
    const appsLink = this.page.getByTitle("پروژه‌ها", { exact: true });
    await expect(appsLink).toBeVisible({ timeout: 60000 });
    await appsLink.click();

    const appList = this.page.getByTestId("app-list-container");
    const chatList = this.page.getByTestId("chat-list-container");
    await expect(async () => {
      expect((await chatList.isVisible()) || (await appList.isVisible())).toBe(
        true,
      );
    }).toPass({ timeout: 60000 });
  }

  private async appListVisible() {
    return this.page.getByTestId("app-list-container").isVisible();
  }

  private async openFirstAppViaList() {
    const appListItem = this.page.locator('[data-testid^="app-list-item-"]');
    await expect(appListItem.first()).toBeVisible({ timeout: 60000 });
    await appListItem.first().click();

    const openInChatButton = this.page.getByRole("button", {
      name: "باز کردن در گفت‌وگو",
      exact: true,
    });
    await expect(openInChatButton).toBeVisible({ timeout: 60000 });
    await expect(openInChatButton).toBeEnabled({ timeout: 60000 });
    await openInChatButton.click();
  }

  private async openFirstChatOrCreateNew() {
    const chatList = this.page.getByTestId("chat-list-container");
    await expect(chatList).toBeVisible({ timeout: 60000 });

    const existingChat = this.page.locator('[data-testid^="chat-list-item-"]');
    const emptyChatList = this.page.getByText("گفت‌وگویی پیدا نشد", {
      exact: true,
    });
    await expect(async () => {
      expect(
        (await existingChat.count()) > 0 || (await emptyChatList.isVisible()),
      ).toBe(true);
    }).toPass({ timeout: 60000 });

    if ((await existingChat.count()) > 0) {
      await existingChat.first().click();
      return;
    }

    await this.page.getByTestId("new-chat-button").click();
  }

  private async waitForChatInput() {
    await expect(this.page.getByTestId("chat-input-container")).toBeVisible({
      timeout: 60000,
    });
  }

  async goToTemplatesTab() {
    await this.goToLibraryTab();
    await this.page.getByRole("tab", { name: "قالب‌ها", exact: true }).click();
  }

  async goToPluginsTab() {
    await this.page.getByRole("link", { name: "افزونه‌ها" }).click();
  }

  async clickBackButton() {
    await this.page
      .getByRole("button", { name: "به عقب برگرد", exact: true })
      .click();
  }

  async selectTemplate(templateName: string) {
    await this.page.getByRole("img", { name: templateName }).click();
  }

  async goToTemplatesAndSelectTemplate(templateName: "قالب Next.js") {
    await this.goToTemplatesTab();
    await this.selectTemplate(templateName);
    await this.goToAppsTab();
  }
}
