// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initializeEmptyImport } from "./initialize_empty_import";

describe("empty folder import", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "chareh-empty-import-"),
    );
  });
  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("creates a runnable starter before dependency installation", async () => {
    expect(await initializeEmptyImport(directory)).toBe(true);
    const manifest = JSON.parse(
      await fs.readFile(path.join(directory, "package.json"), "utf8"),
    );
    expect(manifest.scripts.dev).toContain("vite");
    expect(manifest.dependencies.react).toBeTruthy();
    expect(
      await fs.readFile(path.join(directory, "src/App.tsx"), "utf8"),
    ).toContain("چاره");
    expect(await initializeEmptyImport(directory)).toBe(false);
  });

  it("preserves Git metadata in an otherwise empty folder", async () => {
    await fs.mkdir(path.join(directory, ".git"));
    await fs.writeFile(path.join(directory, ".gitignore"), "private/\n");
    await fs.writeFile(
      path.join(directory, "AI_RULES.md"),
      "Existing project rules",
    );
    expect(await initializeEmptyImport(directory)).toBe(true);
    expect(await fs.readFile(path.join(directory, ".gitignore"), "utf8")).toBe(
      "private/\n",
    );
    expect(await fs.readFile(path.join(directory, "AI_RULES.md"), "utf8")).toBe(
      "Existing project rules",
    );
  });

  it.each([
    "package.json",
    "package.yaml",
    "main.py",
    "README.md",
    "index.html",
    "pnpm-workspace.yaml",
  ])("does not initialize an existing project containing %s", async (file) => {
    await fs.writeFile(path.join(directory, file), "existing content");
    expect(await initializeEmptyImport(directory)).toBe(false);
    expect(await fs.readdir(directory)).toEqual([file]);
    expect(await fs.readFile(path.join(directory, file), "utf8")).toBe(
      "existing content",
    );
  });
});
