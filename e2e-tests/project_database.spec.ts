import { expect } from "@playwright/test";
import { test, Timeout } from "./helpers/test_helper";

test("project database picker and packaged SQLite worker", async ({ po }) => {
  await po.setUp({ autoApprove: true });
  await po.importApp("minimal");
  await po.appManagement.getTitleBarAppNameButton().press("Enter");
  await po.page
    .getByRole("tab", { name: "اتصال‌ها", exact: true })
    .press("Enter");
  const settings = po.page.locator(
    '[data-testid="project-database-settings"]:visible',
  );
  await expect(settings).toBeVisible({ timeout: Timeout.MEDIUM });
  await expect(
    settings.getByRole("button", { name: "SQLite", exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "MySQL", exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "PostgreSQL", exact: true }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: /Supabase|Neon/ }),
  ).toHaveCount(0);
  const testConnection = settings.getByTestId("database-test-connection");
  await expect(testConnection).toBeEnabled({ timeout: Timeout.MEDIUM });
  await testConnection.click();
  await expect(settings.getByTestId("database-feedback")).toHaveText(
    "اتصال برقرار شد",
    { timeout: Timeout.MEDIUM },
  );
});

test("project database picker uses the selected network dialect", async ({
  po,
}) => {
  await po.setUp({ autoApprove: true });
  await po.importApp("minimal");
  await po.appManagement.getTitleBarAppNameButton().press("Enter");
  await po.page
    .getByRole("tab", { name: "اتصال‌ها", exact: true })
    .press("Enter");
  const settings = po.page.locator(
    '[data-testid="project-database-settings"]:visible',
  );
  await settings
    .getByRole("button", { name: "MySQL", exact: true })
    .press("Enter");
  await expect(settings.locator('input[type="number"]')).toHaveValue("3306");
  await expect(settings.locator('input[type="password"]')).toBeVisible();
  await settings
    .getByRole("button", { name: "PostgreSQL", exact: true })
    .press("Enter");
  await expect(settings.locator('input[type="number"]')).toHaveValue("5432");
});
