/**
 * Page object for prompt library functionality.
 * Handles creating and managing prompts.
 */

import { Page } from "@playwright/test";

export class PromptLibrary {
  constructor(public page: Page) {}

  async createPrompt({
    title,
    description,
    content,
    slug,
  }: {
    title: string;
    description?: string;
    content: string;
    slug?: string;
  }) {
    await this.page
      .getByRole("tabpanel", { name: "پرامپت‌ها", exact: true })
      .getByRole("button", { name: "بساز", exact: true })
      .press("Enter");
    await this.page
      .getByRole("menuitem", { name: "ساخت پرامپت", exact: true })
      .press("Enter");
    await this.page.getByPlaceholder("عنوان").fill(title);
    if (description) {
      await this.page.getByPlaceholder("توضیحات (اختیاری)").fill(description);
    }
    if (slug !== undefined) {
      await this.page.getByPlaceholder("دستور اسلش (اختیاری)").fill(slug);
    }
    await this.page.getByPlaceholder("محتوا").fill(content);
    await this.page.getByRole("button", { name: "ذخیره" }).click();
  }
}
