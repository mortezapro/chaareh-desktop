import assert from "node:assert/strict";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "playwright";

// Renders the real component and application CSS. This is an isolated browser
// fixture; no Electron account, provider, wallet or IPC endpoint is contacted.
const root = process.cwd();
const server = await createServer({
  configFile: false,
  root,
  plugins: [react(), tailwind()],
  optimizeDeps: { entries: ["testing/cost-review/index.html"] },
  resolve: { alias: { "@": path.join(root, "src") } },
  server: {
    host: "127.0.0.1",
    port: 0,
    watch: { ignored: [path.join(root, "userData")] },
  },
  logLevel: "error",
});
await server.listen();
console.log("Cost review preview server ready.");
let browser;
try {
  browser = await chromium.launch({ headless: true });
  console.log("Browser ready.");
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await mkdir(path.join(root, "test-results"), { recursive: true });
  for (const [theme, width] of [
    ["dark", 600],
    ["light", 600],
    ["dark", 360],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      `${origin}/testing/cost-review/index.html?lang=fa&theme=${theme}`,
    );
    await page
      .getByRole("heading", { name: "بررسی هزینه قبل از اجرا" })
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      "horizontal overflow",
    );
    const approve = page.getByRole("button", { name: "تأیید و اجرا" });
    assert.equal(await approve.isEnabled(), true);
    const bounds = await approve.boundingBox();
    assert.ok(
      bounds.y + bounds.height <= 900,
      "decision buttons must stay visible",
    );
    await page.screenshot({
      path: path.join(
        root,
        `test-results/cost-review-fa-${theme}-${width}.png`,
      ),
      fullPage: true,
    });
  }
  const field = page.getByLabel("سقف هزینهٔ این اجرا را تنظیم کنید");
  await field.fill("۱۰٫۵");
  assert.equal(
    await page.getByRole("button", { name: "تأیید و اجرا" }).isEnabled(),
    false,
  );
  await page.getByRole("button", { name: "به‌روزرسانی برآورد" }).click();
  await page
    .getByLabel("سقف هزینهٔ این اجرا را تنظیم کنید")
    .filter({ visible: true })
    .waitFor();
  await page
    .getByText(
      "حد بالای برآورد از سقف شما بیشتر است؛ ممکن است اجرا پیش از پایان کار متوقف شود.",
    )
    .waitFor();
  await page.screenshot({
    path: path.join(root, "test-results/cost-review-fa-revised.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "تأیید و اجرا" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Approved task started" })
    .waitFor();
  await page.goto(
    `${origin}/testing/cost-review/index.html?lang=en&theme=light`,
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Task cancelled before execution" })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Cost review browser checks passed: Persian RTL, light/dark, narrow layout, budget revision, explicit approval and cancellation.",
  );
} finally {
  await browser?.close();
  await server.close();
}
