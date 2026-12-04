// @vitest-environment node
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { getcharehEngineBaseUrl } from "./chareh_engine_url";
afterEach(() => vi.unstubAllEnvs());
it("contains no retired network destinations in runtime source", async () => {
  const root = path.resolve("src");
  const files = await readdir(root, { recursive: true });
  const matches: string[] = [];
  for (const name of files) {
    if (
      !/\.(ts|tsx|js|md|json)$/.test(name) ||
      /(?:\.test\.|\.spec\.|__tests__|__snapshots__|testing)/.test(name)
    )
      continue;
    const source = await readFile(path.join(root, name), "utf8");
    if (
      /https?:\/\/(?:[a-z0-9-]+\.)*chareh\.sh(?=[/:?#\s"'`]|$)/im.test(source)
    )
      matches.push(name);
  }
  expect(matches).toEqual([]);
}, 20_000);
it("does not silently select an unavailable hosted engine", () => {
  vi.stubEnv("chareh_ENGINE_URL", "");
  expect(() => getcharehEngineBaseUrl()).toThrow("legacy hosted engine");
});
it("preserves explicitly configured engine integrations", () => {
  vi.stubEnv("chareh_ENGINE_URL", "http://127.0.0.1:8080/v1");
  expect(getcharehEngineBaseUrl()).toBe("http://127.0.0.1:8080/v1");
});
