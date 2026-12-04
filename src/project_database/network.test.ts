// @vitest-environment node
import { describe, expect, it } from "vitest";
import { executeDatabase, introspectDatabase } from "./adapter";
import type { DatabaseConnectionConfig } from "@/shared/project_database";

describe.each([
  ["postgres", "CHAREH_TEST_POSTGRES_URL"],
  ["mysql", "CHAREH_TEST_MYSQL_URL"],
] as const)("real %s adapter", (provider, variable) => {
  it.skipIf(!process.env[variable])(
    "executes CRUD, introspects schema and releases connections",
    async () => {
      const uri = new URL(process.env[variable]!);
      const config: DatabaseConnectionConfig = {
        provider,
        host: uri.hostname,
        port: Number(uri.port) || undefined,
        database: decodeURIComponent(uri.pathname.slice(1)),
        username: decodeURIComponent(uri.username),
        password: decodeURIComponent(uri.password),
      };
      const table = `chareh_adapter_test_${Date.now()}`;
      const placeholder = provider === "postgres" ? "$1" : "?";
      await executeDatabase(
        config,
        `CREATE TABLE ${table}(id INTEGER PRIMARY KEY, title VARCHAR(100))`,
      );
      try {
        await executeDatabase(
          config,
          `INSERT INTO ${table}(id, title) VALUES (1, ${placeholder})`,
          ["original"],
        );
        expect(
          (await executeDatabase(config, `SELECT title FROM ${table}`)).rows,
        ).toEqual([{ title: "original" }]);
        await executeDatabase(
          config,
          `UPDATE ${table} SET title = ${placeholder}`,
          ["updated"],
        );
        expect(await introspectDatabase(config, table)).toContain(table);
        expect(
          (await executeDatabase(config, `DELETE FROM ${table}`)).affectedRows,
        ).toBe(1);
      } finally {
        await executeDatabase(config, `DROP TABLE ${table}`);
      }
    },
  );
});
