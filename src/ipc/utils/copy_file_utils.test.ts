import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeCopyFile } from "./copy_file_utils";

const { findApp, gitAdd, resolveAppPath } = vi.hoisted(() => ({
  findApp: vi.fn(),
  gitAdd: vi.fn(),
  resolveAppPath: vi.fn(),
}));

vi.mock("electron-log", () => ({
  default: {
    scope: () => ({
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }),
  },
}));

vi.mock("./git_utils", () => ({ gitAdd }));
vi.mock("@/db", () => ({
  db: { query: { apps: { findFirst: findApp } } },
}));
vi.mock("@/paths/paths", () => ({ getcharehAppPath: resolveAppPath }));
describe.runIf(process.platform !== "win32")(
  "executeCopyFile canonical mutation paths",
  () => {
    let appPath: string;

    beforeEach(async () => {
      appPath = await fs.mkdtemp(path.join(os.tmpdir(), "chareh-copy-app-"));
      await fs.mkdir(path.join(appPath, "src", "nested"), { recursive: true });
      await fs.writeFile(path.join(appPath, "source.txt"), "copied");
      await fs.symlink(".", path.join(appPath, "self"), "dir");
      gitAdd.mockResolvedValue(undefined);
      findApp.mockResolvedValue({
        id: 987654,
        path: appPath,
      });
      resolveAppPath.mockImplementation((value: string) => value);
    });

    it("uses the canonical destination for copying and Git staging", async () => {
      await executeCopyFile({
        from: "source.txt",
        to: "self/src/nested/index.ts",
        appId: 987654,
      });
      await expect(
        fs.readFile(path.join(appPath, "src", "nested", "index.ts"), "utf8"),
      ).resolves.toBe("copied");
      expect(gitAdd).toHaveBeenCalledWith({
        path: appPath,
        filepath: "src/nested/index.ts",
      });
    });

    afterEach(async () => {
      await fs.rm(appPath, { recursive: true, force: true });
      vi.clearAllMocks();
    });
  },
);
