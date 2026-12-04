import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  pgConfig: vi.fn(),
  pgConnect: vi.fn(),
  pgQuery: vi.fn(),
  pgEnd: vi.fn(),
  mysqlCreate: vi.fn(),
  mysqlQuery: vi.fn(),
  mysqlEnd: vi.fn(),
}));
vi.mock("pg", () => {
  class Client {
    constructor(config: unknown) {
      mocks.pgConfig(config);
    }
    connect = mocks.pgConnect;
    query = mocks.pgQuery;
    end = mocks.pgEnd;
  }
  return { Client, default: { Client } };
});
vi.mock("mysql2/promise", () => ({
  default: { createConnection: mocks.mysqlCreate },
}));
import { executeDatabase } from "./adapter";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.pgConnect.mockResolvedValue(undefined);
  mocks.pgEnd.mockResolvedValue(undefined);
  mocks.pgQuery.mockResolvedValue({
    rows: [{ total: 2 }],
    command: "SELECT",
    rowCount: 1,
  });
  mocks.mysqlCreate.mockResolvedValue({
    query: mocks.mysqlQuery,
    end: mocks.mysqlEnd,
  });
  mocks.mysqlQuery.mockResolvedValue([[{ total: 2 }], []]);
  mocks.mysqlEnd.mockResolvedValue(undefined);
});
describe("network database driver configuration", () => {
  it("uses PostgreSQL extended queries and validated TLS", async () => {
    const result = await executeDatabase(
      {
        provider: "postgres",
        host: "db.example.com",
        database: "app",
        username: "user",
        password: "secret",
        tls: true,
        ca: "certificate",
      },
      "SELECT $1 AS total",
      [2],
    );
    expect(result.rows).toEqual([{ total: 2 }]);
    expect(mocks.pgConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        ssl: { rejectUnauthorized: true, ca: "certificate" },
        connectionTimeoutMillis: 5000,
        statement_timeout: 15000,
      }),
    );
    expect(mocks.pgQuery).toHaveBeenCalledWith({
      text: "SELECT $1 AS total",
      values: [2],
      queryMode: "extended",
    });
    expect(mocks.pgEnd).toHaveBeenCalledOnce();
  });
  it("closes PostgreSQL connections after query failure", async () => {
    mocks.pgQuery.mockRejectedValueOnce(new Error("statement failed"));
    await expect(
      executeDatabase({ provider: "postgres" }, "SELECT 1"),
    ).rejects.toThrow("statement failed");
    expect(mocks.pgEnd).toHaveBeenCalledOnce();
  });
  it("disables MySQL multi-statements and preserves bound values", async () => {
    const result = await executeDatabase(
      {
        provider: "mysql",
        host: "db.example.com",
        database: "app",
        username: "user",
        tls: true,
      },
      "SELECT ? AS total",
      [2],
    );
    expect(result.rows).toEqual([{ total: 2 }]);
    expect(mocks.mysqlCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        port: 3306,
        multipleStatements: false,
        ssl: { rejectUnauthorized: true },
      }),
    );
    expect(mocks.mysqlQuery).toHaveBeenCalledWith(
      { sql: "SELECT ? AS total", timeout: 15000 },
      [2],
    );
    expect(mocks.mysqlEnd).toHaveBeenCalledOnce();
  });
  it("closes MySQL connections after query failure", async () => {
    mocks.mysqlQuery.mockRejectedValueOnce(new Error("statement failed"));
    await expect(
      executeDatabase({ provider: "mysql" }, "SELECT 1"),
    ).rejects.toThrow("statement failed");
    expect(mocks.mysqlEnd).toHaveBeenCalledOnce();
  });
});
