import { expect } from "@playwright/test";
import { test, Timeout } from "./helpers/test_helper";
import { createProductProject } from "./helpers/create-product-project";

test.describe("Back button navigation", () => {
  test("returns from app details to home", async ({ po }) => {
    const appName = "آزمون بازگشت به پروژه‌ها";
    await createProductProject(po, appName, "react");

    await po.appManagement.getTitleBarAppNameButton().click();

    const appDetailsPage = po.page.getByTestId("app-details-page");
    await expect(appDetailsPage).toBeVisible({ timeout: Timeout.MEDIUM });

    await po.page
      .getByRole("button", { name: "به عقب برگرد", exact: true })
      .click();

    await expect(appDetailsPage).toBeHidden({ timeout: Timeout.MEDIUM });
    await expect(
      po.page.getByRole("heading", { name: "شروع کار با چاره" }),
    ).toBeVisible();
  });
});
