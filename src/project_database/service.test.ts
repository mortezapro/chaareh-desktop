// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  sqlite: vi.fn(),
  setup: vi.fn(),
  secure: true,
}));
vi.mock("electron", () => {
  const safeStorage = {
    isEncryptionAvailable: () => mocks.secure,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString(),
  };
  return { safeStorage, default: { safeStorage } };
});
vi.mock("@/paths/paths", () => ({
  getcharehAppPath: (p: string) => p,
  getUserDataPath: () => path.resolve("userData"),
}));
vi.mock("./adapter", () => ({
  executeDatabase: mocks.execute,
  sqliteRequest: mocks.sqlite,
  introspectDatabase: vi.fn(),
}));
vi.mock("./setup", () => ({
  setupDatabaseProject: mocks.setup,
  removeDatabaseEnvironment: vi.fn(),
}));
vi.mock("@/ipc/services/app_operation_coordinator", () => ({
  appOperationCoordinator: {
    run: (_request: unknown, execute: () => unknown) => execute(),
  },
  readAppResource: (resource: string) => resource,
}));
import { createInMemoryTestDb, type TestDb } from "@/testing/test_db";
import { setDatabaseForTesting } from "@/db";
import { apps, projectDatabaseConnections } from "@/db/schema";
import {
  connectDatabase,
  getDatabaseConnection,
  listDatabaseConnections,
  disconnectDatabase,
  resolveDatabaseConfig,
  executeProjectSql,
  projectDatabasePrompt,
} from "./service";
import { previewProjectMigrations, applyProjectMigration } from "./migrations";
import {
  beginDatabaseTestSession,
  releaseDatabaseTestSession,
  recoverDatabaseTestSession,
  finishDatabaseTestSession,
  removeTestDatabaseDirectory,
} from "./test_recovery";

let testDb: TestDb;
let directory: string;
let appId: number;
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.secure = true;
  mocks.execute.mockResolvedValue({
    rows: [],
    affectedRows: 0,
    truncated: false,
  });
  mocks.sqlite.mockResolvedValue({
    rows: [],
    affectedRows: 0,
    truncated: false,
  });
  testDb = createInMemoryTestDb();
  setDatabaseForTesting(testDb);
  directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "chareh-database-service-"),
  );
  [{ id: appId }] = await testDb
    .insert(apps)
    .values({ name: "database-test", path: directory })
    .returning();
});
afterEach(async () => {
  setDatabaseForTesting(null);
  testDb.$client.close();
  await fs.rm(directory, { recursive: true, force: true });
});
const network = {
  provider: "postgres" as const,
  host: "database.example.com",
  database: "app",
  username: "user",
  password: " secret ",
};
describe("project database connections", () => {
  it("does not advertise write tools in read-only database prompts", async () => {
    expect(
      await projectDatabasePrompt(appId, { readOnly: true }),
    ).not.toContain("add_integration");
    await connectDatabase(appId, network, "development");
    const prompt = await projectDatabasePrompt(appId, { readOnly: true });
    expect(prompt).toContain("get_database_table_schema");
    expect(prompt).not.toContain("execute_sql");
  });
  it("does not return passwords through public configuration", async () => {
    const result = await connectDatabase(appId, network, "development");
    expect(result.hasPassword).toBe(true);
    expect(result.config).not.toHaveProperty("password");
    expect(JSON.stringify(await listDatabaseConnections(appId))).not.toContain(
      "secret",
    );
    expect((await getDatabaseConnection(appId))?.password).toBe(" secret ");
  });
  it("retains the previous connection when testing a replacement fails", async () => {
    await connectDatabase(appId, network, "development");
    mocks.execute.mockRejectedValueOnce(new Error("secret driver error"));
    await expect(
      connectDatabase(
        appId,
        { ...network, host: "other.example.com" },
        "development",
      ),
    ).rejects.toThrow("Could not connect");
    expect((await getDatabaseConnection(appId))?.host).toBe(network.host);
  });
  it("keeps a saved password only for the same destination and username", async () => {
    await connectDatabase(appId, network, "development");
    const { password: _password, ...config } = network;
    expect(
      (await resolveDatabaseConfig(appId, config, "development")).password,
    ).toBe(" secret ");
    expect(
      (
        await resolveDatabaseConfig(
          appId,
          { ...config, host: "other.example.com" },
          "development",
        )
      ).password,
    ).toBeUndefined();
  });
  it("rejects insecure secret storage without replacing a connection", async () => {
    mocks.secure = false;
    await expect(
      connectDatabase(appId, network, "development"),
    ).rejects.toThrow("Secure password storage");
    expect((await listDatabaseConnections(appId)).connections).toEqual([]);
  });
  it("requires separate test and application databases", async () => {
    await connectDatabase(appId, network, "development");
    await expect(
      connectDatabase(appId, { ...network, username: "test-user" }, "test"),
    ).rejects.toThrow("must be different");
    await connectDatabase(appId, { ...network, database: "app_test" }, "test");
    await expect(
      resolveDatabaseConfig(
        appId,
        { ...network, database: "app_test" },
        "production",
      ),
    ).rejects.toThrow("test database");
  });
  it("prevents mixing engines between environments", async () => {
    await connectDatabase(appId, network, "development");
    await expect(
      resolveDatabaseConfig(
        appId,
        { ...network, provider: "mysql" },
        "production",
      ),
    ).rejects.toThrow("same database engine");
  });
  it("blocks the application's own database", async () => {
    await expect(
      resolveDatabaseConfig(
        appId,
        { provider: "sqlite", filename: path.resolve("userData/sqlite.db") },
        "development",
      ),
    ).rejects.toThrow("internal application database");
  });
  it("disconnects without deleting a database file", async () => {
    const filename = path.join(directory, "data.sqlite");
    await fs.writeFile(filename, "existing data");
    await connectDatabase(
      appId,
      { provider: "sqlite", filename },
      "development",
    );
    await disconnectDatabase(appId, "development");
    expect(await fs.readFile(filename, "utf8")).toBe("existing data");
    expect(await getDatabaseConnection(appId)).toBeUndefined();
  });
  it("marks legacy projects for reconnection without contacting a provider", async () => {
    await testDb
      .update(apps)
      .set({ databaseNeedsReconnect: true })
      .where(eq(apps.id, appId));
    expect((await listDatabaseConnections(appId)).needsReconnect).toBe(true);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it.each(["supabase_project_id", "neon_project_id"])(
    "retires %s without deleting project records or files",
    async (legacyColumn) => {
      // Reconstruct columns present before the retirement migrations.
      const retiredColumns = [
        "supabase_project_id",
        "supabase_parent_project_id",
        "supabase_organization_slug",
        "supabase_test_user_id",
      ];
      for (const column of retiredColumns) {
        testDb.$client.exec(`ALTER TABLE apps ADD COLUMN ${column} TEXT`);
      }
      const filename = path.join(directory, "keep.txt");
      await fs.writeFile(filename, "project data");
      testDb.$client
        .prepare(`UPDATE apps SET ${legacyColumn} = ? WHERE id = ?`)
        .run("legacy", appId);
      const migration = await fs.readFile(
        path.resolve("drizzle/0054_retire_hosted_database_providers.sql"),
        "utf8",
      );
      testDb.$client.exec(migration);
      testDb.$client.exec(
        await fs.readFile(
          path.resolve("drizzle/0057_lethal_shotgun.sql"),
          "utf8",
        ),
      );
      const updated = await testDb.query.apps.findFirst({
        where: eq(apps.id, appId),
      });
      expect(updated?.databaseNeedsReconnect).toBe(true);
      expect(updated?.neonProjectId).toBeNull();
      const columns = testDb.$client
        .prepare<[], { name: string }>("PRAGMA table_info(apps)")
        .all()
        .map(({ name }) => name);
      for (const column of retiredColumns) {
        expect(columns).not.toContain(column);
      }
      expect(await fs.readFile(filename, "utf8")).toBe("project data");
    },
  );
  it("cascades project deletion to its connection metadata", async () => {
    await connectDatabase(appId, network, "development");
    await testDb.delete(apps).where(eq(apps.id, appId));
    expect(await testDb.select().from(projectDatabaseConnections)).toEqual([]);
  });
});
describe("versioned SQL migrations", () => {
  it("persists DDL before executing it and does not apply it twice", async () => {
    await connectDatabase(appId, network, "development");
    mocks.execute.mockClear();
    const sql = "CREATE TABLE items(id integer primary key)";
    await executeProjectSql(appId, sql);
    const preview = await previewProjectMigrations(appId, "development");
    expect(preview).toHaveLength(1);
    expect(preview[0].sql).toBe(sql);
    expect(preview[0].state).toBe("applied");
    await executeProjectSql(appId, sql);
    expect(
      mocks.execute.mock.calls.filter((call) => call[1] === sql),
    ).toHaveLength(1);
  });
  it("blocks automatic retry after a partial DDL failure", async () => {
    await connectDatabase(appId, network, "development");
    mocks.execute.mockRejectedValueOnce(new Error("DDL failed"));
    const sql = "ALTER TABLE items ADD COLUMN title text";
    await expect(applyProjectMigration(appId, sql)).rejects.toThrow(
      "already have been applied",
    );
    await expect(applyProjectMigration(appId, sql)).rejects.toThrow(
      "previously failed",
    );
    expect(
      (await previewProjectMigrations(appId, "development"))[0].state,
    ).toBe("failed");
  });
  it("reuses the same versioned file when applying to another environment", async () => {
    await connectDatabase(appId, network, "development");
    await connectDatabase(
      appId,
      { ...network, database: "production" },
      "production",
    );
    const sql = "CREATE TABLE migration_reuse(id integer)";
    await applyProjectMigration(appId, sql);
    await applyProjectMigration(appId, sql, "production");
    expect(
      (
        await fs.readdir(path.join(directory, "database/migrations/postgres"))
      ).filter((file) => file.endsWith(".sql")),
    ).toHaveLength(1);
  });
});

describe("database test recovery", () => {
  it("restores the original environment after an interrupted test", async () => {
    await beginDatabaseTestSession(appId, "DATABASE_URL=original\nOTHER=kept");
    await fs.writeFile(
      path.join(directory, ".env.local"),
      "DATABASE_URL=temporary",
    );
    releaseDatabaseTestSession(appId);
    await recoverDatabaseTestSession(appId);
    expect(await fs.readFile(path.join(directory, ".env.local"), "utf8")).toBe(
      "DATABASE_URL=original\nOTHER=kept",
    );
  });
  it("does not restore settings during the session's own restart", async () => {
    await beginDatabaseTestSession(appId, "DATABASE_URL=original");
    await fs.writeFile(path.join(directory, ".env.local"), "DATABASE_URL=test");
    await recoverDatabaseTestSession(appId);
    expect(await fs.readFile(path.join(directory, ".env.local"), "utf8")).toBe(
      "DATABASE_URL=test",
    );
    await finishDatabaseTestSession(appId);
  });
  it("refuses to delete a directory outside the test temporary namespace", async () => {
    await expect(removeTestDatabaseDirectory(directory)).rejects.toThrow(
      "Invalid temporary",
    );
    expect(await fs.stat(directory)).toBeTruthy();
  });
});
