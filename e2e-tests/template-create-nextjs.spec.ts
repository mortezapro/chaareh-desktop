import fs from "fs";
import path from "path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { test } from "./helpers/test_helper";
import { expect } from "@playwright/test";
import { createProductProject } from "./helpers/create-product-project";

test("create next.js app in Persian", async ({ po, electronApp }) => {
  const repository = path.join(po.userDataDir, "next-template-fixture");
  const example = path.join(repository, "examples", "hello-world");
  fs.mkdirSync(example, { recursive: true });
  fs.writeFileSync(
    path.join(example, "package.json"),
    JSON.stringify({
      name: "hello-world",
      private: true,
      scripts: { dev: "next dev" },
      dependencies: { next: "15.5.0", react: "19.1.0", "react-dom": "19.1.0" },
    }),
  );
  execFileSync("git", ["init", "--quiet"], { cwd: repository });
  execFileSync("git", ["add", "--all"], { cwd: repository });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=E2E",
      "-c",
      "user.email=e2e@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "Next.js example",
    ],
    { cwd: repository },
  );

  // Keep the official template URL and sparse clone path in the app flow.
  const gitConfig = path.join(po.userDataDir, "next-template.gitconfig");
  execFileSync("git", [
    "config",
    "--file",
    gitConfig,
    `url.${pathToFileURL(repository).href}.insteadOf`,
    "https://github.com/vercel/next.js",
  ]);
  await electronApp.evaluate((_, configPath) => {
    process.env.GIT_CONFIG_GLOBAL = configPath;
  }, gitConfig);

  const projectPath = await createProductProject(po, "آزمون ساخت پروژه");
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(projectPath, "package.json"), "utf8"),
  );
  expect(packageJson.dependencies.next).toBeTruthy();
  expect(fs.existsSync(path.join(projectPath, ".git"))).toBe(true);
  await expect(po.page.locator("html")).toHaveAttribute("lang", "fa");
  await expect(po.page.locator("html")).toHaveAttribute("dir", "rtl");
});
