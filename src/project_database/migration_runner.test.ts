// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { migrationRunnerSource } from "./migration_runner";
const exec = promisify(execFile);
let directory: string;
beforeAll(async () => {
  await fs.mkdir(path.resolve(".claude/tmp"), { recursive: true });
  directory = await fs.mkdtemp(path.resolve(".claude/tmp/migration-runner-"));
});
afterAll(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true });
});
describe("standalone project migration runner", () => {
  it.each(["sqlite", "mysql", "postgres"] as const)(
    "generates valid JavaScript for %s",
    async (provider) => {
      const filename = path.join(directory, `${provider}.mjs`);
      await fs.writeFile(filename, migrationRunnerSource(provider));
      await exec(process.execPath, ["--check", filename]);
    },
  );
  it("applies ordered SQLite migrations once without Electron", async () => {
    const migrations = path.join(directory, "database/migrations/sqlite");
    await fs.mkdir(migrations, { recursive: true });
    const statements = [
      "CREATE TABLE items(id INTEGER PRIMARY KEY, title TEXT)",
      "INSERT INTO items(title) VALUES ('item')",
    ];
    for (let index = 0; index < statements.length; index++) {
      const sql = statements[index];
      const checksum = createHash("sha256").update(sql).digest("hex");
      await fs.writeFile(
        path.join(
          migrations,
          `${String(index).padStart(16, "0")}_${checksum}.sql`,
        ),
        sql,
      );
    }
    const filename = path.join(directory, "sqlite.mjs");
    const database = path.join(directory, "app.sqlite");
    const options = {
      cwd: directory,
      env: { ...process.env, DATABASE_URL: database },
    };
    await exec(process.execPath, [filename], options);
    await exec(process.execPath, [filename], options);
    const connection = new Database(database);
    try {
      expect(
        connection.prepare("SELECT COUNT(*) AS total FROM items").get(),
      ).toEqual({ total: 1 });
    } finally {
      connection.close();
    }
  });
});
