// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { sqliteRequest } from "./adapter";
let directory: string;
let worker: string;
let database: string;
beforeAll(async () => {
  const base = path.resolve(".claude/tmp");
  await fs.mkdir(base, { recursive: true });
  directory = await fs.mkdtemp(path.join(base, "sqlite-worker-test-"));
  worker = path.join(directory, "sqlite_worker.cjs");
  database = path.join(directory, "database.sqlite");
  await build({
    entryPoints: ["src/project_database/sqlite_worker.ts"],
    outfile: worker,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["better-sqlite3"],
  });
});
afterAll(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true });
});
const query = (sql: string, params?: unknown[]) =>
  sqliteRequest({ filename: database, query: sql, params }, worker);
describe("real SQLite database worker", () => {
  it("creates a database and executes parameterized CRUD", async () => {
    await sqliteRequest({ filename: database, create: true }, worker);
    await query(
      "CREATE TABLE items(id INTEGER PRIMARY KEY, title TEXT NOT NULL)",
    );
    await query("INSERT INTO items(title) VALUES (?)", ["Title with ' quotes"]);
    expect((await query("SELECT title FROM items")).rows).toEqual([
      { title: "Title with ' quotes" },
    ]);
    expect(
      (await query("UPDATE items SET title = ?", ["updated"])).affectedRows,
    ).toBe(1);
    expect((await query("DELETE FROM items")).affectedRows).toBe(1);
  });
  it("makes a consistent backup for isolated tests", async () => {
    await query("INSERT INTO items(title) VALUES (?)", ["original"]);
    const backup = path.join(directory, "backup.sqlite");
    await sqliteRequest({ filename: database, backup }, worker);
    await sqliteRequest(
      { filename: backup, query: "DELETE FROM items" },
      worker,
    );
    expect((await query("SELECT title FROM items")).rows).toEqual([
      { title: "original" },
    ]);
  });
  it("prevents file attachment and multiple statements", async () => {
    await expect(
      query("ATTACH DATABASE 'unrelated.sqlite' AS external"),
    ).rejects.toThrow("not available");
    await expect(query("SELECT 1; DROP TABLE items")).rejects.toThrow();
    expect(
      (await query("SELECT COUNT(*) AS total FROM items")).rows[0].total,
    ).toBe(1);
  });
});
