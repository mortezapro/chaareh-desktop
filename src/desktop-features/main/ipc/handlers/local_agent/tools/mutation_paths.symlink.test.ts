import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renameFileTool } from "./rename_file";
import { writeFileTool } from "./write_file";

const { gitAdd, gitRemove, queueCloudSandboxSnapshotSync } = vi.hoisted(() => ({
  gitAdd: vi.fn(),
  gitRemove: vi.fn(),
  queueCloudSandboxSnapshotSync: vi.fn(),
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

vi.mock("@/ipc/utils/git_utils", () => ({ gitAdd, gitRemove }));
vi.mock("@/ipc/utils/cloud_sandbox_provider", () => ({
  queueCloudSandboxSnapshotSync,
}));

describe.runIf(process.platform !== "win32")(
  "Local Agent canonical mutation paths",
  () => {
    let appPath: string;

    beforeEach(async () => {
      appPath = await fs.mkdtemp(
        path.join(os.tmpdir(), "chareh-mutation-app-"),
      );
      await fs.symlink(".", path.join(appPath, "self"), "dir");
      gitAdd.mockResolvedValue(undefined);
      gitRemove.mockResolvedValue(undefined);
    });

    afterEach(async () => {
      await fs.rm(appPath, { recursive: true, force: true });
      vi.clearAllMocks();
    });

    function context(overrides: Record<string, unknown> = {}) {
      return {
        appId: 123456,
        appPath,

        ...overrides,
      } as any;
    }

    it("writes and synchronizes the canonical path behind an in-app alias", async () => {
      await writeFileTool.execute(
        { path: "self/src/util.ts", content: "export const value = 1;" },
        context(),
      );
      await expect(
        fs.readFile(path.join(appPath, "src", "util.ts"), "utf8"),
      ).resolves.toBe("export const value = 1;");
      expect(queueCloudSandboxSnapshotSync).toHaveBeenCalledWith({
        appId: 123456,
        changedPaths: ["src/util.ts"],
      });
    });

    it("renames through an alias using canonical Git and cloud paths", async () => {
      await fs.writeFile(path.join(appPath, "source.ts"), "source");
      await renameFileTool.execute(
        { from: "self/source.ts", to: "self/src/index.ts" },
        context(),
      );
      expect(gitAdd).toHaveBeenCalledWith({
        path: appPath,
        filepath: "src/index.ts",
      });
      expect(gitRemove).toHaveBeenCalledWith({
        path: appPath,
        filepath: "source.ts",
      });
      expect(queueCloudSandboxSnapshotSync).toHaveBeenCalledWith({
        appId: 123456,
        changedPaths: ["src/index.ts"],
        deletedPaths: ["source.ts"],
      });
    });

    it("renames a direct final symlink entry without moving its target", async () => {
      await fs.writeFile(path.join(appPath, "target.txt"), "target");
      await fs.symlink("target.txt", path.join(appPath, "source-link"));

      await renameFileTool.execute(
        {
          from: "self/source-link",
          to: "self/moved-link",
        },
        context(),
      );

      await expect(
        fs.readFile(path.join(appPath, "target.txt"), "utf8"),
      ).resolves.toBe("target");
      await expect(fs.readlink(path.join(appPath, "moved-link"))).resolves.toBe(
        "target.txt",
      );
      await expect(
        fs.lstat(path.join(appPath, "source-link")),
      ).rejects.toThrow();
    });
  },
);
