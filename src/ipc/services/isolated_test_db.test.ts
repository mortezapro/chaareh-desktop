// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  getConnection: vi.fn(),
  requireConnection: vi.fn(),
  backup: vi.fn(),
  begin: vi.fn(),
  finish: vi.fn(),
  recover: vi.fn(),
  running: new Map(),
  execute: vi.fn(),
}));
vi.mock("@/project_database/service", () => ({
  getDatabaseConnection: mocks.getConnection,
  requireDatabaseConnection: mocks.requireConnection,
}));
vi.mock("@/project_database/adapter", () => ({ sqliteRequest: mocks.backup }));
vi.mock("@/project_database/test_recovery", () => ({
  beginDatabaseTestSession: mocks.begin,
  finishDatabaseTestSession: mocks.finish,
  releaseDatabaseTestSession: vi.fn(),
  recoverDatabaseTestSession: mocks.recover,
  removeTestDatabaseDirectory: vi.fn(),
}));
vi.mock("../utils/process_manager", () => ({
  runningApps: mocks.running,
  stopAppByInfo: vi.fn(),
}));
vi.mock("./app_runtime_service", () => ({
  executeApp: mocks.execute,
  cleanUpPort: vi.fn(),
}));
vi.mock("./app_run_actor_service", () => ({
  appRunActorService: {
    executeAlreadyLockedExternalRestart: (
      _appId: number,
      callback: (context: unknown) => Promise<unknown>,
    ) => callback({ output: { send: vi.fn() } }),
  },
}));
vi.mock("../../paths/paths", () => ({
  getcharehAppPath: (value: string) => value,
}));
vi.mock("../utils/app_env_var_utils", () => ({
  getEnvFilePath: ({ appPath }: { appPath: string }) =>
    path.join(appPath, ".env.local"),
  readEnvFileIfExists: ({ appPath }: { appPath: string }) =>
    fs.readFile(path.join(appPath, ".env.local"), "utf8").catch(() => null),
  parseEnvFile: (content: string) =>
    content
      .split("\n")
      .filter(Boolean)
      .map((line) => ({
        key: line.split("=")[0],
        value: line.slice(line.indexOf("=") + 1),
      })),
  serializeEnvFile: (values: Array<{ key: string; value: string }>) =>
    values.map(({ key, value }) => key + "=" + value).join("\n"),
}));
import { prepareIsolatedTestDatabase } from "./isolated_test_db";
let directory: string;
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.running.clear();
  mocks.getConnection.mockResolvedValue(undefined);
  mocks.execute.mockImplementation(async () => {
    mocks.running.set(1, { processId: 1, proxyUrl: "http://localhost:3000" });
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );
  directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "chareh-isolation-test-"),
  );
  await fs.writeFile(
    path.join(directory, ".env.local"),
    "DATABASE_URL=original\nOTHER=preserved",
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(directory, { recursive: true, force: true });
});
const emit = vi.fn();
const prepare = (runtimeMode = "host") =>
  prepareIsolatedTestDatabase({
    app: { id: 1, path: directory } as any,
    emit,
    runtimeMode,
  });
describe("database test isolation", () => {
  it("leaves projects without a database unchanged", async () => {
    const result = await prepare();
    expect(result.isolation.mode).toBe("none");
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("refuses database tests on unsupported runtimes", async () => {
    mocks.getConnection.mockResolvedValue({
      provider: "sqlite",
      filename: "project.sqlite",
    });
    expect((await prepare("docker")).infraError).toBeTruthy();
  });
  it("uses a SQLite backup and restores the original environment", async () => {
    mocks.getConnection.mockResolvedValue({
      provider: "sqlite",
      filename: "project.sqlite",
    });
    const result = await prepare();
    expect(result.isolation.mode).toBe("sqlite-copy");
    expect(mocks.backup).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: "project.sqlite",
        backup: expect.stringContaining("test.sqlite"),
      }),
    );
    expect(
      await fs.readFile(path.join(directory, ".env.local"), "utf8"),
    ).not.toContain("DATABASE_URL=original");
    await result.teardown();
    expect(await fs.readFile(path.join(directory, ".env.local"), "utf8")).toBe(
      "DATABASE_URL=original\nOTHER=preserved",
    );
    await result.teardown();
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });
  it("requires a separate network database", async () => {
    const config = {
      provider: "mysql",
      host: "server",
      database: "main",
      username: "user",
    };
    mocks.getConnection.mockResolvedValue(config);
    mocks.requireConnection.mockResolvedValue(config);
    expect((await prepare()).infraError).toBeTruthy();
    expect(mocks.begin).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("uses the configured test connection and restores on teardown", async () => {
    mocks.getConnection.mockResolvedValue({
      provider: "postgres",
      host: "server",
      database: "main",
    });
    mocks.requireConnection.mockResolvedValue({
      provider: "postgres",
      host: "server",
      database: "test",
      username: "user",
    });
    const result = await prepare();
    expect(result.isolation.mode).toBe("separate-database");
    expect(
      await fs.readFile(path.join(directory, ".env.local"), "utf8"),
    ).toContain("/test");
    await result.teardown();
  });
});
