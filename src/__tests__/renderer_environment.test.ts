// @vitest-environment node

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import { loadConfigFromFile } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("project details renderer environment", () => {
  it.each([undefined, "enabled", "disabled"])(
    "resolves the legacy layout flag without Node globals (%s)",
    async (value) => {
      vi.stubEnv("chareh_LEGACY_PROJECT_DETAILS", value);
      const loaded = await loadConfigFromFile(
        { command: "build", mode: "production" },
        resolve("vite.renderer.config.mts"),
      );
      expect(loaded).not.toBeNull();
      const source = readFileSync(resolve("src/pages/app-details.tsx"), "utf8");
      const expression = source.match(/const showLegacyLayout =\s*([^;]+);/);
      expect(expression).not.toBeNull();
      const compiled = await transform(
        `globalThis.result = ${expression![1]};`,
        {
          define: loaded!.config.define,
        },
      );
      const context: { result?: boolean } = {};
      runInNewContext(compiled.code, context);
      expect(context.result).toBe(value === "enabled");
    },
  );
});
