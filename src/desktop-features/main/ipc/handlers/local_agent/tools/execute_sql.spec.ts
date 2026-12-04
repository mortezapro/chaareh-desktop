import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ executeProjectSql: vi.fn() }));
vi.mock("@/project_database/service", () => mocks);
import { executeSqlTool } from "./execute_sql";
import type { AgentContext } from "./types";
describe("executeSqlTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.executeProjectSql.mockResolvedValue({
      rows: [],
      affectedRows: 0,
      truncated: false,
    });
  });
  it.each(["sqlite", "mysql", "postgres"] as const)(
    "uses the shared execution service for %s",
    async (provider) => {
      const context = { appId: 19, databaseProvider: provider } as AgentContext;
      expect(executeSqlTool.isEnabled?.(context)).toBe(true);
      await executeSqlTool.execute({ query: "SELECT 1" }, context);
      expect(mocks.executeProjectSql).toHaveBeenCalledWith(19, "SELECT 1");
    },
  );
  it("requires a linked database", () => {
    expect(
      executeSqlTool.isEnabled?.({ databaseProvider: null } as AgentContext),
    ).toBe(false);
  });
  it("requires consent rather than guessing dialect safety", () => {
    expect(
      executeSqlTool.getConsentMetadata?.({ query: "DROP TABLE users" }),
    ).toEqual({ sqlMutatesSchema: true, sqlDeletesData: true });
    expect(executeSqlTool.getConsentPreview?.({ query: "SELECT 1" })).toBe(
      "SELECT 1",
    );
  });
  it("tracks migration files for Git checkpoints", async () => {
    mocks.executeProjectSql.mockResolvedValue({
      rows: [],
      affectedRows: 0,
      truncated: false,
      migrationFile: "database/migrations/migration.sql",
    });
    const result = await executeSqlTool.execute(
      { query: "CREATE TABLE items(id int)" },
      { appId: 19 } as AgentContext,
    );
    expect(
      executeSqlTool.shouldTrackFileMutation?.(
        { query: "" },
        result,
        {} as AgentContext,
      ),
    ).toBe(true);
  });
});

describe("executeSqlTool.shouldTrackMutation", () => {
  const tracks = (query: string) =>
    executeSqlTool.shouldTrackMutation?.({ query }, "", {} as any);

  it("counts a mutation in any statement, not just the first", () => {
    // A miss here leaves run_tests refusing the verifying rerun with
    // "no changes since last run" after a real fix.
    expect(tracks("SELECT 1; UPDATE users SET name = 'x';")).toBe(true);
    expect(tracks("SELECT 1; INSERT INTO users (id) VALUES (1);")).toBe(true);
    expect(tracks("SELECT id FROM users; SELECT count(*) FROM orders;")).toBe(
      false,
    );
  });

  it("counts a SELECT that calls an unknown function", () => {
    expect(tracks("SELECT seed_demo_data();")).toBe(true);
    expect(tracks("SELECT count(*) FROM users WHERE (active OR admin);")).toBe(
      false,
    );
    expect(tracks("SELECT max(id), now() FROM users;")).toBe(false);
  });

  it("counts a SELECT ... INTO as a schema mutation", () => {
    // `SELECT ... INTO new_table` creates a table in PostgreSQL. Missing it
    // leaves run_tests refusing the rerun after the agent seeds test data.
    expect(tracks("SELECT * INTO staging_users FROM users;")).toBe(true);
    expect(tracks("SELECT id, name INTO TEMP tmp_users FROM users;")).toBe(
      true,
    );
    // A plain read whose alias merely starts with "into" must not trip it.
    expect(tracks("SELECT count(*) AS into_total FROM users;")).toBe(false);
    // Keywords/calls inside string literals must not be mistaken for the real
    // thing: a read returning the text "into staging_users" is still read-only.
    expect(tracks("SELECT 'into staging_users';")).toBe(false);
    expect(tracks("SELECT * FROM users WHERE note = 'seed_demo_data()';")).toBe(
      false,
    );
    // A genuine SELECT ... INTO alongside a literal still counts.
    expect(tracks("SELECT 'label' AS tag INTO staging_users FROM users;")).toBe(
      true,
    );
  });

  it("still treats plain reads as no-ops", () => {
    expect(tracks("SELECT * FROM users;")).toBe(false);
    expect(tracks("SHOW search_path;")).toBe(false);
  });
});
