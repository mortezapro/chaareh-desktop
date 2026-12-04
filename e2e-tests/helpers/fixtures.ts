/**
 * Playwright test fixtures for e2e tests.
 * Provides Electron app launching and PageObject initialization.
 */

import { test as base } from "@playwright/test";
import * as eph from "electron-playwright-helpers";
import { ElectronApplication, _electron as electron } from "playwright";
import os from "os";
import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { showDebugLogs } from "./constants";
import { PageObject } from "./page-objects";
import { FAKE_LLM_BASE_PORT } from "./test-ports";
import { PROVIDER_TO_ENV_VAR } from "../../src/ipc/shared/language_model_constants";

export interface ElectronConfig {
  preLaunchHook?: ({
    userDataDir,
    fakeLlmPort,
  }: {
    userDataDir: string;
    fakeLlmPort: number;
  }) => Promise<void>;
  postLaunchHook?: () => Promise<void>;
  showSetupScreen?: boolean;
  showPnpmMinimumReleaseAgeWarning?: boolean;
  launchArgs?: string[];
  testTimeout?: number;
}

export async function launchElectronApp({
  userDataDir,
  fakeLlmPort,
  parallelIndex,
  showSetupScreen = false,
  launchArgs = [],
}: {
  userDataDir: string;
  fakeLlmPort: number;
  parallelIndex: number;
  showSetupScreen?: boolean;
  launchArgs?: string[];
}): Promise<ElectronApplication> {
  const appInfo = eph.parseElectronApp(eph.findLatestBuild());
  process.env.FAKE_LLM_PORT = String(fakeLlmPort);
  process.env.chareh_E2E_PORT_BLOCK_INDEX = String(parallelIndex);
  process.env.OLLAMA_HOST = `http://localhost:${fakeLlmPort}/ollama`;
  process.env.LM_STUDIO_BASE_URL_FOR_TESTING = `http://localhost:${fakeLlmPort}/lmstudio`;
  process.env.chareh_ENGINE_URL = `http://localhost:${fakeLlmPort}/engine/v1`;
  process.env.chareh_GATEWAY_URL = `http://localhost:${fakeLlmPort}/gateway/v1`;
  process.env.chareh_DEFAULT_APPROVE_BUILDS_URL = `http://localhost:${fakeLlmPort}/api/default-approve-builds.txt`;
  process.env.chareh_TEST_PNPM_VERSION ??= "11.1.2";
  process.env.E2E_TEST_BUILD = "true";
  const launchEnv = { ...process.env };
  if (showSetupScreen) {
    for (const name of Object.values(PROVIDER_TO_ENV_VAR)) {
      delete launchEnv[name];
    }
    launchEnv.CODEX_HOME = path.join(userDataDir, "codex-home");
    launchEnv.CLAUDE_CONFIG_DIR = path.join(userDataDir, "claude-config");
  } else {
    launchEnv.OPENAI_API_KEY = "sk-test";
  }

  const electronApp = await electron.launch({
    args: [
      appInfo.main,
      "--enable-logging",
      `--user-data-dir=${userDataDir}`,
      ...launchArgs,
    ],
    env: {
      ...launchEnv,
      chareh_USER_INFO_URL: `http://localhost:${fakeLlmPort}/api/user/info`,
      chareh_E2E_HIDE_WINDOWS:
        process.env.chareh_E2E_HIDE_WINDOWS ??
        (process.platform === "win32" ? "1" : "0"),
    },
    executablePath: appInfo.executable,
  });
  // Node HTTP rejects the localized app name in Electron's default UA.
  await electronApp
    .context()
    .setExtraHTTPHeaders({ "User-Agent": "Chareh-E2E" });
  (electronApp as any).$charehUserDataDir = userDataDir;
  (electronApp as any).$fakeLlmPort = fakeLlmPort;
  return electronApp;
}

// Close through Playwright first so it tears down its Electron protocol
// connections as well as the OS process. Some Electron states can still leave
// close() pending, so retain a bounded process-group kill as a fallback.
export async function terminateElectronApp(electronApp: ElectronApplication) {
  const childProcess = electronApp.process();
  const pid = childProcess.pid;
  console.log(
    `[cleanup:start] Terminating Electron app${pid ? ` ${pid}` : ""}`,
  );

  if (!pid || childProcess.exitCode !== null || childProcess.signalCode) {
    console.log("[cleanup:end] Electron app already exited");
    return;
  }

  let processExited = false;
  const waitForProcessExit = new Promise<void>((resolve) => {
    const done = () => {
      processExited = true;
      resolve();
    };
    childProcess.once("exit", done);
    childProcess.once("close", done);
  });

  let playwrightCloseSucceeded = false;
  const playwrightClose = electronApp
    .close()
    .then(() => {
      playwrightCloseSucceeded = true;
    })
    .catch((error) => {
      console.warn("Playwright Electron close error:", error);
    });

  await Promise.race([
    Promise.all([playwrightClose, waitForProcessExit]),
    new Promise<void>((resolve) => {
      setTimeout(resolve, 5_000);
    }),
  ]);

  if (playwrightCloseSucceeded && processExited) {
    console.log("[cleanup:end] Electron app closed through Playwright");
    return;
  }

  console.warn(
    `[cleanup:timeout] Playwright close did not finish; killing process group ${pid}`,
  );
  try {
    if (process.platform === "win32") {
      if (!processExited) {
        await promisify(execFile)(
          "taskkill.exe",
          ["/f", "/t", "/pid", String(pid)],
          { timeout: 10_000, windowsHide: true },
        );
      }
    } else {
      // Playwright launches Electron as a process-group leader and uses the same
      // negative-PID kill internally. Killing the whole group also terminates
      // preview servers that can otherwise keep the launch process alive.
      process.kill(-pid, "SIGKILL");
    }
  } catch (error) {
    console.warn(`Process-group kill error for Electron PID ${pid}:`, error);
    childProcess.kill("SIGKILL");
  }

  await Promise.race([
    Promise.all([playwrightClose, waitForProcessExit]),
    new Promise<void>((resolve) => {
      setTimeout(resolve, 5_000);
    }),
  ]);

  console.log("[cleanup:end] Electron app terminated");
}

// From https://github.com/microsoft/playwright/issues/8208#issuecomment-1435475930
//
// Note how we mark the fixture as { auto: true }.
// This way it is always instantiated, even if the test does not use it explicitly.
export const test = base.extend<{
  electronConfig: ElectronConfig;
  attachScreenshotsToReport: void;
  electronApp: ElectronApplication;
  po: PageObject;
}>({
  electronConfig: [
    async ({}, use) => {
      // Default configuration - tests can override this fixture
      await use({});
    },
    { auto: true },
  ],
  po: [
    async ({ electronApp, electronConfig }, use, testInfo) => {
      const page = await electronApp.firstWindow();
      // firstWindow can return the initial about:blank page before navigation.
      await page.waitForURL(/^(file|https?):/, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForLoadState("domcontentloaded");
      await page.waitForFunction(() =>
        Boolean((window as any).electron?.ipcRenderer),
      );

      const hiddenTestWindow =
        (process.env.chareh_E2E_HIDE_WINDOWS ??
          (process.platform === "win32" ? "1" : "0")) === "1";
      if (hiddenTestWindow) {
        // Hidden Chromium windows can suspend animation completion events.
        await page.addStyleTag({
          content:
            "*, *::before, *::after { animation: none !important; transition: none !important; }",
        });
      }

      const po = new PageObject(electronApp, page, {
        userDataDir: (electronApp as any).$charehUserDataDir,
        fakeLlmPort: (electronApp as any).$fakeLlmPort,
        testInfo,
      });
      if (electronConfig.showPnpmMinimumReleaseAgeWarning) {
        await page.evaluate(async () => {
          await (window as any).electron.ipcRenderer.invoke(
            "set-user-settings",
            {
              enablePnpmMinimumReleaseAgeWarning: true,
              hidePnpmMinimumReleaseAgeWarning: false,
            },
          );
        });
      } else {
        await page.evaluate(async () => {
          await (window as any).electron.ipcRenderer.invoke(
            "set-user-settings",
            {
              enablePnpmMinimumReleaseAgeWarning: false,
              hidePnpmMinimumReleaseAgeWarning: true,
            },
          );
        });
      }
      await use(po);
    },
    { auto: true },
  ],
  attachScreenshotsToReport: [
    async ({ electronApp }, use, testInfo) => {
      await use();

      // After the test we can check whether the test passed or failed.
      if (testInfo.status !== testInfo.expectedStatus) {
        const page = electronApp.windows()[0];
        if (!page) {
          console.error("Unable to take failure screenshot: no window is open");
          return;
        }
        try {
          await testInfo.attach("page-text", {
            body: await page.locator("body").innerText({ timeout: 5_000 }),
            contentType: "text/plain",
          });
        } catch (error) {
          console.error("Error capturing failure text", error);
        }
        const hiddenTestWindow =
          (process.env.chareh_E2E_HIDE_WINDOWS ??
            (process.platform === "win32" ? "1" : "0")) === "1";
        if (hiddenTestWindow) return;
        try {
          const screenshot = await page.screenshot({ timeout: 5_000 });
          await testInfo.attach("screenshot", {
            body: screenshot,
            contentType: "image/png",
          });
        } catch (error) {
          console.error("Error taking screenshot on failure", error);
        }
      }
    },
    { auto: true },
  ],
  electronApp: [
    async ({ electronConfig }, use, testInfo) => {
      if (electronConfig.testTimeout !== undefined) {
        testInfo.setTimeout(electronConfig.testTimeout);
      }
      // Calculate worker-specific port for fake LLM server
      // Each parallel worker gets its own server to avoid test interference
      const fakeLlmPort = FAKE_LLM_BASE_PORT + testInfo.parallelIndex;

      const profilesDir = path.join(testInfo.project.outputDir, ".profiles");
      mkdirSync(profilesDir, { recursive: true });
      const userDataDir = mkdtempSync(
        path.join(
          profilesDir,
          `chareh-e2e-tests-worker-${testInfo.parallelIndex}-`,
        ),
      );
      // Each launch starts from the supported default unless its own hook
      // selects another version. Do not inherit a previous scenario's value.
      delete process.env.chareh_TEST_PNPM_VERSION;
      const sfwGitHubToken = process.env.SFW_GITHUB_TOKEN;
      let electronApp: ElectronApplication;
      try {
        if (electronConfig.preLaunchHook) {
          await electronConfig.preLaunchHook({ userDataDir, fakeLlmPort });
        }
        // The token exists only for trusted Node-side fixture setup. Never let
        // Electron or generated-app child processes inherit it.
        delete process.env.SFW_GITHUB_TOKEN;
        electronApp = await launchElectronApp({
          userDataDir,
          fakeLlmPort,
          parallelIndex: testInfo.parallelIndex,
          showSetupScreen: electronConfig.showSetupScreen,
          launchArgs: electronConfig.launchArgs,
        });
      } finally {
        if (sfwGitHubToken === undefined) {
          delete process.env.SFW_GITHUB_TOKEN;
        } else {
          process.env.SFW_GITHUB_TOKEN = sfwGitHubToken;
        }
      }

      console.log("electronApp launched!");
      if (showDebugLogs) {
        // Listen to main process output immediately
        electronApp.process().stdout?.on("data", (data) => {
          console.log(`MAIN_PROCESS_STDOUT: ${data.toString()}`);
        });
        electronApp.process().stderr?.on("data", (data) => {
          console.error(`MAIN_PROCESS_STDERR: ${data.toString()}`);
        });
      }
      electronApp.on("close", () => {
        console.log(`Electron app closed listener:`);
      });

      electronApp.on("window", async (page) => {
        const filename = page.url()?.split("/").pop();
        console.log(`Window opened: ${filename}`);

        // capture errors
        page.on("pageerror", (error) => {
          console.error(error);
        });
        // capture console messages
        page.on("console", (msg) => {
          console.log(msg.text());
        });
      });

      try {
        await use(electronApp);
        if (electronConfig.postLaunchHook) {
          await electronConfig.postLaunchHook();
        }
      } finally {
        await terminateElectronApp(electronApp);
        // Windows locks can affect several nested paths in the same profile.
        // Keep retries short so profile cleanup leaves time for worker teardown.
        await rm(userDataDir, {
          recursive: true,
          force: true,
          maxRetries: 2,
          retryDelay: 200,
        }).catch((error) =>
          console.warn("Failed to remove the temporary E2E profile", error),
        );
      }
    },
    { auto: true },
  ],
});

/**
 * Creates a test with custom Electron configuration.
 */
export function testWithConfig(config: ElectronConfig) {
  return test.extend({
    electronConfig: async ({}, use) => {
      await use(config);
    },
  });
}

/**
 * Creates a test with custom Electron configuration, but skips on Windows.
 */
export function testWithConfigSkipIfWindows(config: ElectronConfig) {
  if (os.platform() === "win32") {
    return test.skip;
  }
  return test.extend({
    electronConfig: async ({}, use) => {
      await use(config);
    },
  });
}

/**
 * Wrapper that skips tests on Windows platform.
 */
export const testSkipIfWindows = os.platform() === "win32" ? test.skip : test;
