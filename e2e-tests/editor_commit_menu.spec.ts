import { test, Timeout } from "./helpers/test_helper";
import { expect, type Page } from "@playwright/test";
import path from "path";
import { execFileSync, execSync } from "child_process";
import {
  replaceEditorContent,
  selectFileAndWaitForEditor,
} from "./helpers/monaco_editor";

function configureGitForE2eCommit(appPath: string) {
  execFileSync("git", ["config", "user.email", "test@example.com"], {
    cwd: appPath,
  });
  execFileSync("git", ["config", "user.name", "Test User"], {
    cwd: appPath,
  });
  execFileSync("git", ["config", "commit.gpgsign", "false"], {
    cwd: appPath,
  });
}

// Freeze the generated app after runtime setup so only the two editor changes
// belong to the commit under test. Runtime setup can also create a lockfile.
function commitRuntimeBaselineChanges(appPath: string) {
  const status = execSync("git status --short", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();
  if (!status) {
    return;
  }

  configureGitForE2eCommit(appPath);
  execFileSync("git", ["add", "--all"], {
    cwd: appPath,
  });
  execFileSync("git", ["commit", "-m", "E2E runtime baseline"], {
    cwd: appPath,
  });
}

function treeRow(page: Page, filePath: string) {
  return page.locator(
    `[data-testid="file-tree-file"][data-path="${filePath}"]`,
  );
}

function treeDirRow(page: Page, dirPath: string) {
  return page.locator(`[data-testid="file-tree-dir"][data-path="${dirPath}"]`);
}

async function editAndSaveFile(
  page: Page,
  fileName: string,
  filePath: string,
  content: string,
) {
  await selectFileAndWaitForEditor(page, fileName, filePath);

  const row = treeRow(page, filePath);
  // A locator matching nothing satisfies a negated assertion, so pin the row
  // down first: otherwise a collapsed folder or a drifted path would let every
  // "no marker" check below pass without the feature ever running.
  await expect(row).toBeVisible({ timeout: Timeout.MEDIUM });
  await expect(row).not.toHaveAttribute("data-marker");

  await replaceEditorContent(page, content);
  // The editor still holds focus, so the buffer is dirty and the tree marks it.
  await expect(row).toHaveAttribute("data-marker", "unsaved", {
    timeout: Timeout.MEDIUM,
  });
  // The rollup carries the same state up, so a collapsed ancestor still points
  // at the unsaved buffer buried inside it.
  const parentDir = filePath.split("/").slice(0, -1).join("/");
  await expect(treeDirRow(page, parentDir)).toHaveAttribute(
    "data-marker",
    "unsaved",
    { timeout: Timeout.MEDIUM },
  );

  await page.locator('[data-testid="save-file-button"]:visible').press("Enter");
  await expect(
    page.locator('[data-testid="save-file-button"]:visible'),
  ).toBeDisabled({
    timeout: Timeout.MEDIUM,
  });
  // Saving stages the file, so the marker flips from unsaved to uncommitted —
  // on the row and on the rollup that mirrors it.
  await expect(row).toHaveAttribute("data-marker", "uncommitted", {
    timeout: Timeout.MEDIUM,
  });
  await expect(treeDirRow(page, parentDir)).toHaveAttribute(
    "data-marker",
    "uncommitted",
    { timeout: Timeout.MEDIUM },
  );
}

// Editing two files in the code editor and clicking "کامیت کن" should produce a
// SINGLE commit containing both files (previously each save was its own commit).
test("editor commit menu commits multiple staged files at once", async ({
  po,
}, testInfo) => {
  testInfo.setTimeout(Timeout.EXTRA_LONG * 4);
  await po.setUp({ autoApprove: true });
  await po.sendPrompt("foo");
  // CodeView intentionally stays in its runtime-loading state while the first
  // app start installs dependencies. That install can exceed the UI timeout
  // on Windows, so wait on the underlying readiness signal first.
  await po.appManagement.ensurePnpmInstall();
  await po.previewPanel.expectPreviewIframeIsVisible(Timeout.EXTRA_LONG);

  const appPath = await po.appManagement.getCurrentAppPath();
  if (!appPath) {
    throw new Error("No app path found");
  }
  commitRuntimeBaselineChanges(appPath);
  configureGitForE2eCommit(appPath);
  expect(
    execFileSync("git", ["status", "--short"], {
      cwd: appPath,
      encoding: "utf-8",
    }).trim(),
  ).toBe("");

  const headBeforeEdits = execSync("git rev-parse HEAD", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();

  const appComponentPath = path.join("src", "App.tsx");
  const stylesPath = path.join("src", "index.css");

  await po.previewPanel.clickTogglePreviewPanel();
  await po.previewPanel.selectPreviewMode("code");
  await expect(
    po.page.getByText("در حال بارگیری فایل ها...", { exact: false }),
  ).toBeHidden({ timeout: Timeout.LONG });

  // Edit and save two files. Saving stages (does not commit) each file.
  const appComponentContent = 'export const EditedApp = "commit-menu";\n';
  const stylesContent = "body { --commit-menu: 1; }\n";
  const appComponentTreePath = appComponentPath.replace(/\\/g, "/");
  const stylesTreePath = stylesPath.replace(/\\/g, "/");
  await editAndSaveFile(
    po.page,
    "App.tsx",
    appComponentTreePath,
    appComponentContent,
  );
  await editAndSaveFile(po.page, "index.css", stylesTreePath, stylesContent);

  // Collapsed or not, the ancestor folders advertise the buried changes.
  await expect(treeDirRow(po.page, "src")).toHaveAttribute(
    "data-marker",
    "uncommitted",
  );

  // The Commit button shows the number of staged files.
  const commitButton = po.page.getByTestId("editor-commit-button");
  await expect(commitButton).toContainText("2", { timeout: Timeout.MEDIUM });

  // The dropdown lists both staged files.
  await po.page.getByTestId("staged-files-trigger").press("Enter");
  const stagedItems = po.page.getByTestId("staged-file-item");
  await expect(stagedItems).toHaveCount(2);
  await expect(stagedItems.filter({ hasText: "App.tsx" })).toHaveCount(1);
  await expect(stagedItems.filter({ hasText: "index.css" })).toHaveCount(1);

  // Clicking a staged file opens its working-tree diff.
  await stagedItems.filter({ hasText: "index.css" }).press("Enter");
  await expect(po.page.getByTestId("staged-diff-view")).toBeVisible({
    timeout: Timeout.MEDIUM,
  });
  await po.page.getByTestId("staged-diff-back-button").press("Enter");
  await expect(po.page.getByTestId("staged-diff-view")).not.toBeVisible();

  // Open the commit dialog and verify both files are listed.
  await commitButton.press("Enter");
  const dialog = po.page.getByTestId("editor-commit-dialog");
  await expect(dialog).toBeVisible();

  const filesList = po.page.getByTestId("editor-commit-files-list");
  await expect(filesList).toContainText("App.tsx");
  await expect(filesList).toContainText("index.css");

  // The commit message is prefilled; replace it with a unique message.
  const messageInput = po.page.getByTestId("editor-commit-message-input");
  await expect(messageInput).toBeVisible();
  expect((await messageInput.inputValue()).length).toBeGreaterThan(0);
  const commitMessage = "E2E test - multi-file editor commit";
  await messageInput.clear();
  await messageInput.fill(commitMessage);

  // Clicking a file in the dialog closes it and opens that file's diff...
  await filesList
    .getByTestId("commit-file-item")
    .filter({ hasText: "index.css" })
    .press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(po.page.getByTestId("staged-diff-view")).toBeVisible({
    timeout: Timeout.MEDIUM,
  });

  // ...and leaving the diff brings the dialog back with the message intact.
  await po.page.getByTestId("staged-diff-back-button").press("Enter");
  await expect(dialog).toBeVisible();
  await expect(messageInput).toHaveValue(commitMessage);

  await po.page.getByTestId("editor-commit-confirm-button").press("Enter");
  await po.toastNotifications.waitForToast("success");

  // Dialog closes and the staged-file count badge disappears.
  await expect(dialog).not.toBeVisible();
  await expect(commitButton).not.toContainText("2", {
    timeout: Timeout.MEDIUM,
  });

  // Committing clears every tree marker, including the folder rollups. Each row
  // is pinned down first so a missing row cannot satisfy the negated assertion.
  const clearedRows = [
    treeRow(po.page, appComponentTreePath),
    treeRow(po.page, stylesTreePath),
    treeDirRow(po.page, "src"),
  ];
  for (const row of clearedRows) {
    await expect(row).toBeVisible({ timeout: Timeout.MEDIUM });
    await expect(row).not.toHaveAttribute("data-marker", {
      timeout: Timeout.MEDIUM,
    });
  }

  // Exactly ONE new commit was created, with our message...
  const headAfterCommit = execSync("git rev-parse HEAD", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();
  expect(headAfterCommit).not.toBe(headBeforeEdits);
  const parentOfHead = execSync("git rev-parse HEAD~1", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();
  expect(parentOfHead).toBe(headBeforeEdits);

  const lastCommitMessage = execSync("git log -1 --format=%s", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();
  expect(lastCommitMessage).toBe(commitMessage);

  // ...and that single commit contains BOTH edited files.
  const committedFiles = execSync(
    "git diff-tree --no-commit-id --name-only -r HEAD",
    { cwd: appPath, encoding: "utf-8" },
  ).trim();
  expect(committedFiles).toContain(appComponentPath.replace(/\\/g, "/"));
  expect(committedFiles).toContain(stylesPath.replace(/\\/g, "/"));

  // Working tree is clean again.
  const status = execSync("git status --short", {
    cwd: appPath,
    encoding: "utf-8",
  }).trim();
  expect(status).toBe("");
});
