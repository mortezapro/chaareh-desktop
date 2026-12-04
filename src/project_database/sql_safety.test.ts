import { describe, expect, it } from "vitest";
import { databaseSqlConsent, isDatabaseSchemaChange } from "./sql_safety";
describe("database SQL consent", () => {
  it.each(["sqlite", "mysql"] as const)(
    "does not trust the PostgreSQL classifier for %s",
    (provider) => {
      expect(
        databaseSqlConsent("PRAGMA writable_schema = ON", provider)
          .sqlMutatesSchema,
      ).toBe(true);
      expect(
        databaseSqlConsent("CALL update_everything()", provider).sqlDeletesData,
      ).toBe(true);
    },
  );
  it("identifies schema statements behind comments", () => {
    expect(
      isDatabaseSchemaChange("-- migration\nCREATE TABLE items(id int)"),
    ).toBe(true);
    expect(isDatabaseSchemaChange("SELECT 1")).toBe(false);
  });
});
