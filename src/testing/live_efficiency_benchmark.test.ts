// @vitest-environment node
// Opt-in only: real gateway calls, isolated local Go backend and disposable project.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { chromium } from "@playwright/test";
const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map() };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
vi.mock("@/main/chareh_account_auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/main/chareh_account_auth")>()),
  accountSessionToken: async () =>
    process.env.BENCHMARK_SESSION_TOKEN ?? "local-efficiency-benchmark-session",
  accountManagedIdentity: async () => "isolated-live-benchmark",
}));
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "./chat_flow_harness";
import { reactStarterFiles } from "@/ipc/utils/react_starter";
import { cancelAllActiveStreams } from "@/ipc/handlers/chat_stream_handlers";
import { setCreditFunding } from "@/ipc/services/credit_billing";
import {
  MANAGED_ADVANCED_MODEL_ID,
  isManagedModelId,
} from "@/shared/managed_models";
import { managedContextPolicy } from "@/desktop-features/main/ipc/handlers/local_agent/request_context";

describe.skipIf(process.env.CHAREH_LIVE_BENCHMARK !== "1")(
  "live efficiency benchmark",
  () => {
    let harness: ChatFlowHarness;
    const model =
      process.env.BENCHMARK_MANAGED_MODEL ?? MANAGED_ADVANCED_MODEL_ID;
    const label = (process.env.BENCHMARK_RUN || "trial").replace(
      /[^a-zA-Z0-9_-]/g,
      "",
    );
    const artifacts = path.resolve("../.tmp/efficiency-benchmark", label);
    const scenario = process.env.BENCHMARK_SCENARIO ?? "starter";
    const targeted = scenario !== "starter";
    const npmCli = path.join(
      path.dirname(process.execPath),
      "node_modules/npm/bin/npm-cli.js",
    );
    const npm = (...args: string[]) =>
      execFileSync(process.execPath, [npmCli, ...args], {
        cwd: harness.appDir,
        encoding: "utf8",
        timeout: 180000,
        stdio: "pipe",
      });
    beforeAll(async () => {
      if (!isManagedModelId(model)) throw new Error("Unknown benchmark model");
      if (process.env.chareh_AI_API_URL !== "http://127.0.0.1:55440/v1")
        throw new Error(
          "Live benchmarks require the isolated loopback backend",
        );
      harness = await setupChatFlowHarness({
        electronMock: h,
        chatMode: "local-agent",
        selectedModel: { provider: "chareh-managed", name: model },
        settings: {
          enableCodeExplorer: false,
          enableAppBlueprint: false,
          agentToolConsents: {
            add_dependency: "always",
            restart_app: "never",
            reinstall_and_restart_app: "never",
          },
        },
      });
      // Explicit test-only financial ceiling; production defaults are unchanged.
      await setCreditFunding({ maxSpendMicrocredits: "200000000" });
      fs.mkdirSync(artifacts, { recursive: true });
      for (const [relative, content] of Object.entries(reactStarterFiles)) {
        const target = path.join(harness.appDir, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
      if (targeted) {
        const src = path.join(harness.appDir, "src");
        fs.writeFileSync(
          path.join(src, "App.tsx"),
          'import { total } from "./total";\nexport default function App() { return <main><h1>Orders</h1><p>{total(3, 4)}</p></main>; }\n',
        );
        fs.writeFileSync(
          path.join(src, "total.ts"),
          'import { combine } from "./combine";\nexport const total = combine;\n',
        );
        fs.writeFileSync(
          path.join(src, "combine.ts"),
          `export const combine = (a: number, b: number) => a ${scenario === "ui" ? "+" : "-"} b;\n`,
        );
        if (scenario === "large") {
          const fixtures = path.join(src, "modules");
          fs.mkdirSync(fixtures);
          for (let i = 0; i < 300; i++)
            fs.writeFileSync(
              path.join(fixtures, `module-${i}.ts`),
              `export const unrelated${i} = ${i};\n`,
            );
        }
      }
      npm(
        "install",
        "--offline",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
      );
      execFileSync("git", ["add", "-A"], { cwd: harness.appDir });
      execFileSync("git", ["commit", "-m", "Bundled React starter"], {
        cwd: harness.appDir,
      });
    }, 240000);
    afterAll(async () => {
      await cancelAllActiveStreams();
      await harness?.dispose();
    });
    it("builds and renders the requested dashboard with metered real model usage", async () => {
      let accepted = false;
      let failure: string | undefined;
      let agentElapsedMs: number | undefined;
      const readUsage = async () => {
        const response = await fetch("http://127.0.0.1:55440/benchmark/usage");
        if (!response.ok)
          throw new Error(`Usage endpoint returned ${response.status}`);
        return (await response.json()) as Array<{
          runId: string;
          step: number;
          charge: number;
          usage: {
            prompt_tokens: number;
            completion_tokens: number;
            prompt_cache_hit_tokens: number;
            completion_tokens_details?: { reasoning_tokens?: number };
          } | null;
        }>;
      };
      const before = await readUsage();
      const oldRuns = new Set(before.map((row) => row.runId));
      const started = Date.now();
      try {
        const result = await harness.streamChat(
          scenario === "ui"
            ? "Change only the Orders page heading to Order overview. Verify with a production build."
            : targeted
              ? "Fix the order total at its source so combining 3 and 4 renders 7. Trace total through its imported implementation and keep the Orders heading. Verify with a production build."
              : "سریع انجامش بده. فقط layout رو بزن. یه صفحه استارتر بزن که سایدبار و هدر و فقط ظاهر باشه . محتوای اون صفحه مهم نیست. یه چیز معمولی بزن.",
        );
        agentElapsedMs = Date.now() - started;
        const errors = result.eventsFor("chat:response:error");
        fs.writeFileSync(
          path.join(artifacts, "response.txt"),
          result.messages
            .filter((m) => m.role === "assistant")
            .map((m) => m.content)
            .join("\n"),
        );
        for (const file of harness.getAppFiles()) {
          const target = path.join(artifacts, "app", file.relativePath);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, file.content);
        }
        expect(errors).toEqual([]);
        fs.writeFileSync(
          path.join(artifacts, "build.log"),
          npm("run", "build"),
        );
        const preview = spawn(
          process.execPath,
          [
            path.join(harness.appDir, "node_modules/vite/bin/vite.js"),
            "preview",
            "--host",
            "127.0.0.1",
            "--port",
            "55441",
            "--strictPort",
          ],
          { cwd: harness.appDir, stdio: "ignore", windowsHide: true },
        );
        try {
          await vi.waitFor(
            async () =>
              expect((await fetch("http://127.0.0.1:55441")).ok).toBe(true),
            { timeout: 15000 },
          );
          const browser = await chromium.launch({ headless: true });
          try {
            const page = await browser.newPage({
              viewport: { width: 1440, height: 1000 },
            });
            const runtimeErrors: string[] = [];
            page.on("pageerror", (error) => runtimeErrors.push(error.message));
            await page.goto("http://127.0.0.1:55441", {
              waitUntil: "networkidle",
            });
            await page.screenshot({
              path: path.join(artifacts, "desktop.png"),
              fullPage: true,
            });
            expect(await page.locator("body").innerText()).not.toBe("");
            expect(runtimeErrors).toEqual([]);
            if (targeted) {
              expect(await page.locator("h1").innerText()).toBe(
                scenario === "ui" ? "Order overview" : "Orders",
              );
              expect(await page.locator("main p").innerText()).toBe("7");
              if (scenario !== "ui") {
                const source = fs.readFileSync(
                  path.join(harness.appDir, "src/combine.ts"),
                  "utf8",
                );
                expect(source).not.toBe(
                  "export const combine = (a: number, b: number) => a - b;\n",
                );
              }
            }
            await page.setViewportSize({ width: 390, height: 844 });
            await page.screenshot({
              path: path.join(artifacts, "mobile.png"),
              fullPage: true,
            });
            expect(
              await page.evaluate(
                () =>
                  document.documentElement.scrollWidth <= window.innerWidth + 1,
              ),
            ).toBe(true);
            const main = await page
              .locator('main,[role="main"]')
              .first()
              .boundingBox();
            expect(main?.width ?? 0).toBeGreaterThanOrEqual(390 * 0.7);
          } finally {
            await browser.close();
          }
        } finally {
          preview.kill();
        }
        accepted = true;
      } catch (error) {
        failure = String(error);
        throw error;
      } finally {
        const usage = (await readUsage()).filter(
          (row) => !oldRuns.has(row.runId),
        );
        const unknownSteps = usage.filter((row) => row.usage == null).length;
        const chargeMicrocredits = usage.reduce(
          (sum, row) => sum + row.charge,
          0,
        );
        fs.writeFileSync(
          path.join(artifacts, "report.json"),
          JSON.stringify(
            {
              label,
              scenario,
              model,
              contextPolicy: managedContextPolicy(),
              evidence: process.env.BENCHMARK_DISABLE_EVIDENCE !== "1",
              evidencePrompt:
                process.env.CHAREH_EVIDENCE_PROMPT_EXPERIMENT ?? null,
              effortVariant: process.env.AI_ACTION_EFFORT_EXPERIMENT ?? null,
              elapsedMs: Date.now() - started,
              agentElapsedMs,
              accepted,
              failure,
              usage,
              unknownSteps,
              chargeMicrocredits,
              firstStepInputTokens: usage[0]?.usage?.prompt_tokens ?? null,
              firstStepCachedInputTokens:
                usage[0]?.usage?.prompt_cache_hit_tokens ?? null,
              reasoningTokens: usage.reduce(
                (sum, row) =>
                  sum +
                  (row.usage?.completion_tokens_details?.reasoning_tokens ?? 0),
                0,
              ),
            },
            null,
            2,
          ),
        );
        if (accepted) expect(usage.length).toBeGreaterThan(0);
      }
    }, 600000);
  },
);
