import { describe, expect, it } from "vitest";
import { databaseTarget, databaseUrl } from "./project_database";
import { DatabaseConnectionSchema } from "@/ipc/types/database";

describe("project database configuration", () => {
  it("requires engine-specific fields and rejects removed providers", () => {
    expect(
      DatabaseConnectionSchema.safeParse({ provider: "supabase" }).success,
    ).toBe(false);
    expect(
      DatabaseConnectionSchema.safeParse({ provider: "mysql", host: "server" })
        .success,
    ).toBe(false);
    expect(
      DatabaseConnectionSchema.parse({
        provider: "sqlite",
        filename: "data/app.sqlite",
      }).provider,
    ).toBe("sqlite");
    expect(
      DatabaseConnectionSchema.safeParse({
        provider: "postgres",
        host: "server",
        database: "app\0",
        username: "user",
      }).success,
    ).toBe(false);
  });
  it("encodes credentials without losing whitespace or reserved characters", () => {
    const config = {
      provider: "postgres" as const,
      host: "db.example.com",
      database: "app",
      username: "user@team",
      password: " secret:@# ",
    };
    const url = new URL(databaseUrl(config));
    expect(decodeURIComponent(url.username)).toBe(config.username);
    expect(decodeURIComponent(url.password)).toBe(config.password);
    expect(url.port).toBe("5432");
    expect(
      databaseUrl({ provider: "sqlite", filename: "data/app.sqlite" }),
    ).toBe("data/app.sqlite");
  });
  it("compares database destinations independently of credentials", () => {
    expect(
      databaseTarget({
        provider: "mysql",
        host: "DB.EXAMPLE",
        database: "app",
        username: "one",
      }),
    ).toBe(
      databaseTarget({
        provider: "mysql",
        host: "db.example",
        port: 3306,
        database: "app",
        username: "two",
      }),
    );
  });
});
