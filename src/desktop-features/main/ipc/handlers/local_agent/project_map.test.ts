// @vitest-environment node
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { buildProjectMap } from "./project_map";

vi.mock("@/utils/codebase", () => ({
  listCodebaseFileMetadata: async ({ appPath }: { appPath: string }) => {
    const files = (
      await fs.readdir(appPath, { recursive: true, withFileTypes: true })
    )
      .filter((entry) => entry.isFile())
      .map((entry) => ({
        path: path
          .relative(appPath, path.join(entry.parentPath, entry.name))
          .split(path.sep)
          .join("/"),
      }));
    return { files, sizeStats: { fileCount: files.length, totalBytes: 0 } };
  },
}));
vi.mock("@/ipc/utils/framework_utils", () => ({
  detectFrameworkType: () => "vite",
}));

it("refreshes untracked and nested paths and manifest commands while bounding the initial map", async () => {
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), "chareh-map-"));
  const getMap = () =>
    buildProjectMap({
      appPath,
      projectId: 1,
      request: "Check `packages/web/src/فارسی.ts`.",
      selectedPaths: ["chosen.ts"],
      databaseProvider: null,
      databaseTools: [],
    });
  try {
    expect(await getMap()).toContain('"incomplete":true');
    await fs.mkdir(path.join(appPath, "packages/web/src"), { recursive: true });
    await fs.writeFile(path.join(appPath, "packages/web/src/فارسی.ts"), "");
    await fs.writeFile(path.join(appPath, "chosen.ts"), "");
    const manifest = path.join(appPath, "package.json");
    await fs.writeFile(
      manifest,
      JSON.stringify({ packageManager: "pnpm@10", scripts: { dev: "vite" } }),
    );
    const first = await getMap();
    expect(first).toContain(
      '["chosen.ts","packages/web/src/فارسی.ts","package.json"]',
    );
    expect(first).toContain("pnpm run dev");
    await fs.rename(
      path.join(appPath, "packages/web/src/فارسی.ts"),
      path.join(appPath, "packages/web/src/main.ts"),
    );
    await fs.unlink(path.join(appPath, "chosen.ts"));
    await fs.writeFile(
      manifest,
      JSON.stringify({
        packageManager: "pnpm@10",
        scripts: { build: "vite build" },
      }),
    );
    const second = await getMap();
    expect(second).toContain("packages/web/src/main.ts");
    expect(second).toContain("pnpm run build");
    expect(second).not.toContain("فارسی.ts");
    expect(second).not.toContain("chosen.ts");
    expect(second?.length).toBeLessThanOrEqual(8000);
  } finally {
    await fs.rm(appPath, { recursive: true, force: true });
  }
});
