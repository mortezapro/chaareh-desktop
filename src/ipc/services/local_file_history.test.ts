import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { LocalFileHistory } from "./local_file_history";

describe("LocalFileHistory", () => {
  let root: string;
  let history: LocalFileHistory;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "chareh-history-"));
    history = new LocalFileHistory(root);
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("persists uncommitted and empty contents across service restarts", async () => {
    await history.record(1, "src/a.ts", "original");
    await history.record(1, "src/a.ts", "");
    history = new LocalFileHistory(root);
    const versions = await history.list(1, "src/a.ts");
    expect(versions).toHaveLength(2);
    expect(await history.read(1, "src/a.ts", versions[0].id)).toBe("");
    expect(await history.read(1, "src/a.ts", versions[1].id)).toBe("original");
  });

  it("deduplicates consecutive saves, including concurrent requests", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () => history.record(1, "a", "same")),
    );
    expect(await history.list(1, "a")).toHaveLength(1);
  });

  it("isolates apps and files and normalizes Windows separators", async () => {
    await history.record(1, "src\\a.ts", "private");
    expect(await history.list(2, "src/a.ts")).toEqual([]);
    expect(await history.list(1, "other.ts")).toEqual([]);
    expect(await history.list(1, "src/a.ts")).toHaveLength(1);
    await expect(history.read(1, "src/a.ts", "../../secret")).rejects.toThrow(
      "Invalid history version",
    );
  });

  it("retains only the newest 50 versions and bounds snapshot size", async () => {
    for (let i = 0; i < 53; i++) await history.record(1, "a", String(i));
    const versions = await history.list(1, "a");
    expect(versions).toHaveLength(50);
    expect(await history.read(1, "a", versions[0].id)).toBe("52");
    expect(await history.read(1, "a", versions[49].id)).toBe("3");
    await history.record(1, "large", "a".repeat(1024 * 1024 + 1));
    expect(await history.list(1, "large")).toEqual([]);
  });
});
