import { expect } from "@playwright/test";
import { test } from "./helpers/test_helper";
import path from "path";
import fs from "fs";

test("env var", async ({ po }) => {
  await po.setUp();
  await po.importApp("minimal");
  const appPath = await po.appManagement.getCurrentAppPath();

  await po.previewPanel.selectPreviewMode("configure");

  // Create a new env var
  await po.page
    .getByRole("button", { name: "افزودن متغیر محیطی" })
    .press("Enter");
  await po.page.getByRole("textbox", { name: "کلید" }).press("Enter");
  await po.page.getByRole("textbox", { name: "کلید" }).fill("aKey");

  await po.page.getByRole("textbox", { name: "مقدار" }).press("Enter");
  await po.page.getByRole("textbox", { name: "مقدار" }).fill("aValue");

  await po.page.getByRole("button", { name: "ذخیره" }).press("Enter");
  await snapshotEnvVar({ appPath, name: "create-aKey" });

  // Create second env var
  await po.page
    .getByRole("button", { name: "افزودن متغیر محیطی" })
    .press("Enter");
  await po.page.getByRole("textbox", { name: "کلید" }).press("Enter");
  await po.page.getByRole("textbox", { name: "کلید" }).fill("bKey");

  await po.page.getByRole("textbox", { name: "مقدار" }).press("Enter");
  await po.page.getByRole("textbox", { name: "مقدار" }).fill("bValue");

  await po.page.getByRole("button", { name: "ذخیره" }).press("Enter");
  await snapshotEnvVar({ appPath, name: "create-bKey" });

  // Edit second env var
  await po.page.getByTestId("edit-env-var-bKey").press("Enter");
  await po.page.getByRole("textbox", { name: "مقدار" }).press("Enter");
  await po.page.getByRole("textbox", { name: "مقدار" }).fill("bValue2");
  await po.page.getByTestId("save-edit-env-var").press("Enter");
  await snapshotEnvVar({ appPath, name: "edit-bKey" });

  // Delete first env var
  const deleteButton = po.page.getByTestId("delete-env-var-aKey");
  await expect(deleteButton).toBeEnabled();
  await deleteButton.press("Enter");
  await expect(deleteButton).toBeHidden();
  await snapshotEnvVar({ appPath, name: "delete-aKey" });
});

async function snapshotEnvVar({
  appPath,
  name,
}: {
  appPath: string;
  name: string;
}) {
  await expect(() => {
    const envFile = path.join(appPath, ".env.local");
    const envFileContent = fs.readFileSync(envFile, "utf8");
    expect(envFileContent).toMatchSnapshot({ name });
  }).toPass();
}
