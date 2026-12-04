// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { chromium } from "playwright";
import { expect, it } from "vitest";

it("uses pointer cursors for interactive controls and preserves disabled and text cursors", async () => {
  const base = path.resolve("src/styles");
  const source = await readFile(path.join(base, "globals.css"), "utf8");
  const compiler = await compile(source, { base, onDependency() {} });
  const css = compiler.build(["cursor-text", "cursor-grab"]);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style>
      <button id="button">Save</button>
      <a id="link" href="#">Link</a>
      <div id="tab" role="tab">Tab</div>
      <div id="menu" role="menuitem">Menu</div>
      <input id="checkbox" type="checkbox">
      <label id="label" for="checkbox">Check</label>
      <button id="disabled" disabled>Disabled</button>
      <div id="aria-disabled" role="tab" aria-disabled="true">Disabled</div>
      <div id="data-disabled" role="option" data-disabled>Disabled</div>
      <div id="enabled" role="option" data-disabled="false">Enabled</div>
      <input id="text" type="text">
      <button id="grab" class="cursor-grab">Drag</button>`);
    for (const id of [
      "button",
      "link",
      "tab",
      "menu",
      "checkbox",
      "label",
      "enabled",
    ]) {
      expect(
        await page
          .locator(`#${id}`)
          .evaluate((el) => getComputedStyle(el).cursor),
      ).toBe("pointer");
    }
    for (const id of ["disabled", "aria-disabled", "data-disabled"]) {
      expect(
        await page
          .locator(`#${id}`)
          .evaluate((el) => getComputedStyle(el).cursor),
      ).toBe("default");
    }
    expect(
      await page.locator("#text").evaluate((el) => getComputedStyle(el).cursor),
    ).toBe("text");
    expect(
      await page.locator("#grab").evaluate((el) => getComputedStyle(el).cursor),
    ).toBe("grab");
  } finally {
    await browser.close();
  }
}, 20_000);
