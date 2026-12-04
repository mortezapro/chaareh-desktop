/**
 * Page object for the curated-catalog section of the Plugins page.
 */

import { Page, expect } from "@playwright/test";
import { Timeout } from "../../constants";

export class Catalog {
  constructor(public page: Page) {}

  card(name: string) {
    return this.page
      .getByTestId("catalog-row")
      .filter({ has: this.page.getByText(name, { exact: true }) });
  }

  async addFromCatalog(name: string) {
    const card = this.card(name);
    await expect(card).toBeVisible({ timeout: Timeout.MEDIUM });
    await card.getByRole("button", { name: "Add" }).click();
  }

  // stdio entries open a run-locally consent dialog before the add
  // proceeds; confirm it.
  async confirmStdioConsent() {
    await this.page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Add plugin" })
      .click();
  }

  async expectAdded(name: string) {
    await expect(
      this.page.getByTestId("plugin-row").filter({
        has: this.page.getByRole("button", {
          name: `Open ${name}`,
          exact: true,
        }),
      }),
    ).toBeVisible({
      timeout: Timeout.MEDIUM,
    });
  }

  async search(text: string) {
    await this.page
      .getByRole("textbox", { name: "جست‌وجو در کاتالوگ" })
      .fill(text);
  }
}
