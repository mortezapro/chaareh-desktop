import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { projectDatabaseMigrations } from "@/db/schema";
import { getcharehAppPath } from "@/paths/paths";
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";
import {
  databaseTarget,
  type DatabaseEnvironment,
} from "@/shared/project_database";
import { executeDatabase } from "./adapter";
import { getDatabaseApp, requireDatabaseConnection } from "./service";
import { assertMutationPathAllowed } from "@/ipc/utils/path_utils";

export const sqlChecksum = (sql: string) =>
  createHash("sha256").update(sql).digest("hex");
// Caller owns provider, app-path and repository-worktree claims.
export async function applyProjectMigration(
  appId: number,
  sql: string,
  environment: DatabaseEnvironment = "development",
) {
  const config = await requireDatabaseConnection(appId, environment);
  const app = await getDatabaseApp(appId);
  const checksum = sqlChecksum(sql);
  const target = databaseTarget(config);
  const predicate = and(
    eq(projectDatabaseMigrations.appId, appId),
    eq(projectDatabaseMigrations.target, target),
    eq(projectDatabaseMigrations.checksum, checksum),
  );
  const [previous] = await db
    .select()
    .from(projectDatabaseMigrations)
    .where(predicate);
  if (previous?.state === "applied")
    return {
      rows: [],
      affectedRows: 0,
      truncated: false,
      migrationFile: "",
      alreadyApplied: true,
    };
  if (previous)
    throw new charehError(
      "This migration previously failed or was interrupted. Inspect the database before retrying; DDL may have been partially applied.",
      charehErrorKind.Conflict,
    );
  const directory = path.join(
    getcharehAppPath(app.path),
    "database/migrations",
    config.provider,
  );
  await assertMutationPathAllowed({
    appPath: getcharehAppPath(app.path),
    relativePath: `database/migrations/${config.provider}`,
  });
  await fs.mkdir(directory, { recursive: true });
  const existingFiles = await fs.readdir(directory);
  const existingFile = existingFiles.find((file) =>
    file.endsWith(`_${checksum}.sql`),
  );
  const sequence = existingFiles.reduce(
    (next, file) =>
      /^\d{16}_[a-f0-9]{64}\.sql$/.test(file)
        ? Math.max(next, Number(file.slice(0, 16)) + 1)
        : next,
    Date.now(),
  );
  const filename = path.join(
    directory,
    existingFile ?? `${String(sequence).padStart(16, "0")}_${checksum}.sql`,
  );
  await assertMutationPathAllowed({
    appPath: getcharehAppPath(app.path),
    relativePath: path.relative(getcharehAppPath(app.path), filename),
  });
  try {
    await fs.writeFile(filename, sql, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (sqlChecksum(await fs.readFile(filename, "utf8")) !== checksum)
      throw new charehError(
        "Migration checksum mismatch",
        charehErrorKind.Conflict,
      );
  }
  await db
    .insert(projectDatabaseMigrations)
    .values({ appId, target, checksum, state: "pending" });
  try {
    await executeDatabase(
      config,
      "CREATE TABLE IF NOT EXISTS __chareh_migrations (checksum VARCHAR(64) PRIMARY KEY, state VARCHAR(16) NOT NULL)",
    );
    const placeholder = config.provider === "postgres" ? "$1" : "?";
    const placeholder2 = config.provider === "postgres" ? "$2" : "?";
    const external = await executeDatabase(
      config,
      `SELECT state FROM __chareh_migrations WHERE checksum = ${placeholder}`,
      [checksum],
    );
    if (external.rows[0]?.state === "applied") {
      await db
        .update(projectDatabaseMigrations)
        .set({ state: "applied" })
        .where(predicate);
      return {
        rows: [],
        affectedRows: 0,
        truncated: false,
        migrationFile: "",
        alreadyApplied: true,
      };
    }
    if (external.rows.length)
      throw new charehError(
        "This migration was interrupted on the database. Inspect its state before retrying.",
        charehErrorKind.Conflict,
      );
    await executeDatabase(
      config,
      `INSERT INTO __chareh_migrations(checksum, state) VALUES (${placeholder}, ${placeholder2})`,
      [checksum, "pending"],
    );
    const result = await executeDatabase(config, sql);
    await executeDatabase(
      config,
      `UPDATE __chareh_migrations SET state = ${placeholder} WHERE checksum = ${placeholder2}`,
      ["applied", checksum],
    );
    await db
      .update(projectDatabaseMigrations)
      .set({ state: "applied" })
      .where(predicate);
    return {
      ...result,
      migrationFile: path.relative(getcharehAppPath(app.path), filename),
      alreadyApplied: false,
    };
  } catch (error) {
    await db
      .update(projectDatabaseMigrations)
      .set({ state: "failed" })
      .where(predicate);
    if (ischarehError(error)) throw error;
    throw new charehError(
      "Migration failed. Inspect the database before retrying; some changes may already have been applied. The SQL file was preserved.",
      charehErrorKind.External,
    );
  }
}
export async function previewProjectMigrations(
  appId: number,
  environment: DatabaseEnvironment,
) {
  const config = await requireDatabaseConnection(appId, environment);
  const app = await getDatabaseApp(appId);
  const directory = path.join(
    getcharehAppPath(app.path),
    "database/migrations",
    config.provider,
  );
  await assertMutationPathAllowed({
    appPath: getcharehAppPath(app.path),
    relativePath: `database/migrations/${config.provider}`,
  });
  const files = await fs
    .readdir(directory)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  const migrations = [];
  for (const file of files
    .filter((file) => /^\d{16}_[a-f0-9]{64}\.sql$/.test(file))
    .sort()) {
    await assertMutationPathAllowed({
      appPath: getcharehAppPath(app.path),
      relativePath: `database/migrations/${config.provider}/${file}`,
    });
    const sql = await fs.readFile(path.join(directory, file), "utf8");
    if (
      Buffer.byteLength(sql) > 256_000 ||
      !file.endsWith("_" + sqlChecksum(sql) + ".sql")
    )
      throw new charehError(
        "Invalid migration file",
        charehErrorKind.Validation,
      );
    const [record] = await db
      .select()
      .from(projectDatabaseMigrations)
      .where(
        and(
          eq(projectDatabaseMigrations.appId, appId),
          eq(projectDatabaseMigrations.target, databaseTarget(config)),
          eq(projectDatabaseMigrations.checksum, sqlChecksum(sql)),
        ),
      );
    migrations.push({
      checksum: sqlChecksum(sql),
      sql,
      state: record?.state ?? ("new" as const),
    });
  }
  return migrations;
}
