// Run only after npm run build. Every service is a loopback fake; the profile
// and encrypted central session are isolated from the user's real account.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright";
import * as eph from "electron-playwright-helpers";

const user = "11111111-1111-4111-8111-111111111111";
const walletId = "22222222-2222-4222-8222-222222222222";
const quoteId = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const runId = "55555555-5555-4555-8555-555555555555";
const token = "s".repeat(43);
const expiry = new Date(Date.now() + 86400000).toISOString();
const wallet = {
  id: walletId,
  teamId: null,
  accountingVersion: "credits_v1",
  unit: "credits",
  availableMicrocredits: "9007199254740993",
  reservedMicrocredits: "1000000",
  expiringMicrocredits: "0",
  nextExpiry: expiry,
};
let order;
let resumed = false;
const mutations = [];
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const input = raw ? JSON.parse(raw) : null;
  const route = new URL(req.url, "http://fixture").pathname;
  res.setHeader("Content-Type", "application/json");
  const json = (value) => res.end(JSON.stringify(value));
  if (route === "/v1/auth/session")
    return json({
      id: user,
      workspaceId: user,
      name: "Credit fixture",
      email: "credit@example.test",
    });
  if (
    route.startsWith("/v1/product/") ||
    route.startsWith("/v1/billing/") ||
    route === "/v1/teams" ||
    route.startsWith("/v1/ai/")
  ) {
    assert.equal(req.headers.authorization, `Bearer ${token}`);
    if (req.method === "POST") {
      assert.ok(req.headers["idempotency-key"]);
      mutations.push({ route, input });
    }
  }
  if (route === "/v1/product/onboarding")
    return json({
      dismissed: input?.dismissed ?? false,
      revision: 1,
      asOf: expiry,
      firstRunCompleted: false,
      hasPaidSubscription: true,
      availableMicrocredits: wallet.availableMicrocredits,
      welcome: null,
      privatePayload: "must be stripped",
    });
  if (route === "/v1/product/notifications")
    return json({ unread: "0", items: [] });
  if (route === "/v1/product/status")
    return json({
      asOf: expiry,
      components: ["ai", "payments", "worker"].map((component) => ({
        component,
        state: "unknown",
        message: "",
        updatedAt: null,
        revision: 0,
      })),
    });
  if (route === "/v1/product/recovering-runs") return json([]);
  if (route === "/v1/billing/wallets") return json([wallet]);
  if (route === `/v1/billing/wallets/${walletId}`)
    return json({
      ...wallet,
      consumptionWarningPercent: 50,
      lots: [],
      memberLimits: [],
    });
  if (route === "/v1/teams") return json({ teams: [], invitations: [] });
  if (route === "/v1/billing/orders")
    return json({
      orders: order ? [{ ...order, team_id: null, number: "FIXTURE" }] : [],
      total: order ? 1 : 0,
      page: 1,
    });
  if (route === "/v1/billing/credit-offers")
    return json({
      subscriptionSalesEnabled: true,
      topupSalesEnabled: true,
      upgradesEnabled: true,
      plans: [
        {
          id: "pro",
          name: "Pro",
          priceToman: 2500000,
          includedMicrocredits: "2500000000",
          projects: 5,
          maxSeats: 5,
        },
      ],
    });
  if (route === "/v1/billing/credit-quotes")
    return json({
      accountingVersion: "credits_v1",
      unit: "credits",
      id: quoteId,
      expiresAt: expiry,
      snapshot: {
        planName: "Pro",
        seats: 1,
        total: 2500000,
        tax: 0,
        credit: {
          accountingVersion: "credits_v1",
          unit: "credits",
          kind: input.kind,
          walletId,
          acquisition: {
            includedMicrocredits: "2500000000",
            tariffVersion: "deepseek-pro-v1",
            policy: { version: "packaged-fixture" },
          },
        },
      },
    });
  if (route === "/v1/billing/credit-orders") {
    assert.equal(input.quoteId, quoteId);
    assert.equal(input.total, undefined);
    order = { id: orderId, status: "draft", total: 2500000 };
    return json(order);
  }
  if (route === `/v1/billing/orders/${orderId}/cancel`) {
    order.status = "expired";
    return json({ message: "Saved." });
  }
  if (route === "/v1/ai/usage") return json([]);
  if (route === "/v1/ai/conversations") return json({ conversations: [] });
  const run = {
    id: runId,
    conversationId: quoteId,
    status: resumed ? "queued" : "budget_paused",
    step: 1,
    deadline: expiry,
    resumeBefore: new Date(Date.now() + 600000).toISOString(),
    accountingVersion: "credits_v1",
    unit: "credits",
    walletId,
    usedMicrocredits: "100000000",
    reservedMicrocredits: "0",
    maxSpendMicrocredits: resumed ? "200000000" : "100000000",
  };
  if (route === "/v1/ai/runs") return json({ runs: [run] });
  if (route === `/v1/ai/runs/${runId}/budget`) {
    assert.equal(input.maxSpendMicrocredits, "200000000");
    resumed = true;
    return json({
      ...run,
      status: "queued",
      maxSpendMicrocredits: "200000000",
    });
  }
  res.statusCode = 404;
  json({
    error: {
      code: "fixture_route_missing",
      message: "No fixture for this route.",
    },
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const directory = await mkdtemp(path.join(os.tmpdir(), "chareh-credit-smoke-"));
let app;
try {
  const built = eph.parseElectronApp(
    eph.findLatestBuild(process.env.CHAREH_SMOKE_BUILD_DIR),
  );
  const env = {};
  for (const key of [
    "PATH",
    "Path",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramFiles",
    "ProgramFiles(x86)",
  ])
    if (process.env[key]) env[key] = process.env[key];
  Object.assign(env, {
    E2E_TEST_BUILD: "true",
    OPENAI_API_KEY: "sk-fixture",
    chareh_PLUGIN_API_URL: `${base}/v1`,
    chareh_AI_API_URL: `${base}/v1`,
    chareh_ENGINE_URL: `${base}/engine/v1`,
    chareh_GATEWAY_URL: `${base}/gateway/v1`,
    chareh_TELEMETRY_URL: `${base}/telemetry`,
    XDG_CONFIG_HOME: path.join(directory, "config"),
    GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
  });
  app = await electron.launch({
    executablePath: built.executable,
    args: [built.main, `--user-data-dir=${directory}`],
    env,
    timeout: 60000,
  });
  const seeded = await app.evaluate(
    async ({ app, safeStorage }, input) => {
      await app.whenReady();
      if (!safeStorage.isEncryptionAvailable())
        throw new Error("OS session encryption unavailable in smoke host");
      return {
        directory: app.getPath("userData"),
        encrypted: safeStorage
          .encryptString(
            JSON.stringify({
              accessToken: input.token,
              sessionToken: input.token,
              userId: input.user,
              workspaceId: input.user,
            }),
          )
          .toString("base64"),
      };
    },
    { token, user },
  );
  assert.equal(path.resolve(seeded.directory), path.resolve(directory));
  await writeFile(
    path.join(directory, "chareh-account-session.bin"),
    Buffer.from(seeded.encrypted, "base64"),
  );
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => !!window.electron?.ipcRenderer);
  const product = await page.evaluate(async () => ({
    guide: await window.electron.ipcRenderer.invoke("product:onboarding"),
    status: await window.electron.ipcRenderer.invoke("product:status"),
  }));
  assert.equal(
    product.guide.availableMicrocredits,
    wallet.availableMicrocredits,
  );
  assert.equal(product.guide.privatePayload, undefined);
  assert.ok(product.status.components.every((c) => c.state === "unknown"));
  const values = await page.evaluate(() =>
    window.electron.ipcRenderer.invoke("credits:wallets"),
  );
  assert.equal(values[0].availableMicrocredits, "9007199254740993");
  assert.ok(!JSON.stringify(values).includes(token));
  await page
    .getByText(/Account chats|گفت.وگوهای حساب/, { exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: /Chareh AI Credits|اعتبار هوش مصنوعی چاره/ })
    .waitFor({ timeout: 30000 });
  await page
    .getByLabel(/Maximum credits per task|سقف اعتبار هر کار/)
    .first()
    .fill("200");
  await page
    .getByRole("button", { name: /Approve higher cap|تأیید سقف بالاتر/ })
    .click();
  await page
    .getByRole("button", { name: /Approve higher cap|تأیید سقف بالاتر/ })
    .waitFor({ state: "hidden" });
  await page
    .getByText(/Purchase|خرید/, { exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: /Get authoritative quote|دریافت قیمت قطعی/ })
    .click();
  await page
    .getByLabel(/Invoice buyer name|نام خریدار فاکتور/)
    .fill("Packaged fixture");
  await page.getByRole("button", { name: /Create order|صدور سفارش/ }).click();
  await page.getByText("draft", { exact: true }).waitFor();
  await mkdir("test-results", { recursive: true });
  await page.screenshot({
    path: "test-results/credits-packaged.png",
    fullPage: true,
  });
  assert.ok(resumed);
  assert.equal(
    mutations.filter((m) => m.route === "/v1/billing/credit-orders").length,
    1,
  );
  console.log(
    "Packaged credit smoke passed: OS-encrypted fixture session, preload/IPC, exact balances, trusted account route, budget approval and quote checkout; no live services.",
  );
} catch (error) {
  if (app) {
    const page = await app.firstWindow();
    await mkdir("test-results", { recursive: true });
    await page
      .screenshot({ path: "test-results/credits-packaged-failure.png" })
      .catch(() => {});
    console.error(
      "Packaged fixture state:",
      page.url(),
      (await page.locator("body").innerText()).slice(0, 1200),
    );
  }
  throw error;
} finally {
  if (app) {
    let timer;
    await Promise.race([
      app.close(),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          app.process().kill();
          resolve();
        }, 15000);
      }),
    ]);
    clearTimeout(timer);
  }
  await new Promise((resolve) => server.close(resolve));
  const target = path.resolve(directory);
  if (
    target.startsWith(
      path.join(path.resolve(os.tmpdir()), "chareh-credit-smoke-"),
    )
  )
    await rm(target, { recursive: true, force: true });
}
