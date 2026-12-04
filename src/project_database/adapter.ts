import { Worker } from "node:worker_threads";
import path from "node:path";
import { Client } from "pg";
import mysql from "mysql2/promise";
import type { DatabaseConnectionConfig } from "@/shared/project_database";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

export interface DatabaseResult {
  rows: Record<string, unknown>[];
  affectedRows: number;
  truncated: boolean;
}

function schemaDdl(sql: string): string {
  if (Buffer.byteLength(sql) > 512_000)
    throw new charehError(
      "Schema is too large. Request one table at a time.",
      charehErrorKind.Precondition,
    );
  return sql;
}
export function sqliteRequest(
  input: {
    filename: string;
    query?: string;
    params?: unknown[];
    backup?: string;
    create?: boolean;
  },
  workerFilename = path.join(__dirname, "sqlite_worker.js"),
): Promise<DatabaseResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerFilename, {
      workerData: input,
      resourceLimits: { maxOldGenerationSizeMb: 64 },
    });
    let settled = false;
    const finish = (error?: Error, result?: DatabaseResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Do not release the app's coordinator claim while a timed-out worker
      // could still be writing to the database.
      void worker.terminate().then(
        () => {
          if (error) reject(error);
          else resolve(result!);
        },
        (terminationError) => reject(error ?? terminationError),
      );
    };
    const timer = setTimeout(
      () => finish(new Error("Database query timed out")),
      15_000,
    );
    worker.once("message", (message) =>
      finish(
        message.error ? new Error(message.error) : undefined,
        message.result,
      ),
    );
    worker.once("error", (error) => finish(error));
    worker.once("exit", () =>
      finish(new Error("Database worker exited before returning a result")),
    );
  });
}

export function boundDatabaseResult(
  rows: Record<string, unknown>[],
  affectedRows = 0,
): DatabaseResult {
  let bytes = 0;
  const result: Record<string, unknown>[] = [];
  for (const row of rows) {
    const plain = JSON.parse(
      JSON.stringify(row, (_key, value) =>
        typeof value === "bigint" ? String(value) : value,
      ),
    );
    bytes += Buffer.byteLength(JSON.stringify(plain));
    if (result.length >= 500 || bytes > 512_000) break;
    result.push(plain);
  }
  return { rows: result, affectedRows, truncated: result.length < rows.length };
}

export async function executeDatabase(
  config: DatabaseConnectionConfig,
  query: string,
  params: unknown[] = [],
): Promise<DatabaseResult> {
  if (config.provider === "sqlite")
    return sqliteRequest({ filename: config.filename!, query, params });
  const ssl = config.tls
    ? { rejectUnauthorized: true, ...(config.ca ? { ca: config.ca } : {}) }
    : undefined;
  if (config.provider === "postgres") {
    const client = new Client({
      host: config.host,
      port: config.port ?? 5432,
      database: config.database,
      user: config.username,
      password: config.password,
      ssl,
      connectionTimeoutMillis: 5000,
      query_timeout: 15_000,
      statement_timeout: 15_000,
    });
    try {
      await client.connect();
      // Extended protocol rejects multiple commands before executing any of them.
      const request = { text: query, values: params, queryMode: "extended" };
      const result = await client.query(request);
      if (Array.isArray(result))
        throw new Error("Execute one SQL statement at a time.");
      return boundDatabaseResult(
        result.rows,
        result.command === "SELECT" ? 0 : (result.rowCount ?? 0),
      );
    } finally {
      await client.end();
    }
  }
  const connection = await mysql.createConnection({
    host: config.host,
    port: config.port ?? 3306,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl,
    connectTimeout: 5000,
    multipleStatements: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  try {
    const [rows] = await connection.query(
      { sql: query, timeout: 15_000 },
      params,
    );
    return Array.isArray(rows)
      ? boundDatabaseResult(rows as Record<string, unknown>[])
      : boundDatabaseResult([], "affectedRows" in rows ? rows.affectedRows : 0);
  } finally {
    await connection.end();
  }
}

export async function introspectDatabase(
  config: DatabaseConnectionConfig,
  tableName?: string,
): Promise<string> {
  const table = tableName?.trim() || undefined;
  if (config.provider === "sqlite") {
    const result = await executeDatabase(
      config,
      "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__chareh_%'" +
        (table ? " AND (name = ? OR tbl_name = ?)" : "") +
        " ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, name",
      table ? [table, table] : [],
    );
    if (result.truncated)
      throw new charehError(
        "Schema is too large. Request one table at a time.",
        charehErrorKind.Precondition,
      );
    return schemaDdl(result.rows.map((row) => `${row.sql};`).join("\n\n"));
  }
  if (config.provider === "mysql") {
    const result = await executeDatabase(
      config,
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()" +
        (table ? " AND TABLE_NAME = ?" : "") +
        " ORDER BY TABLE_NAME",
      table ? [table] : [],
    );
    const ddl: string[] = [];
    if (result.truncated || result.rows.length > 100)
      throw new charehError(
        "Schema is too large. Request one table at a time.",
        charehErrorKind.Precondition,
      );
    for (const row of result.rows) {
      const name = String(row.TABLE_NAME).replace(/`/g, "``");
      const created = await executeDatabase(
        config,
        `SHOW CREATE TABLE \`${name}\``,
      );
      ddl.push(`${Object.values(created.rows[0] ?? {})[1] ?? ""};`);
      const triggers = await executeDatabase(
        config,
        "SELECT TRIGGER_NAME, ACTION_TIMING, EVENT_MANIPULATION, ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = ? ORDER BY TRIGGER_NAME",
        [row.TABLE_NAME],
      );
      for (const trigger of triggers.rows) {
        const triggerName = String(trigger.TRIGGER_NAME).replace(/`/g, "``");
        ddl.push(
          `CREATE TRIGGER \`${triggerName}\` ${trigger.ACTION_TIMING} ${trigger.EVENT_MANIPULATION} ON \`${name}\` FOR EACH ROW ${trigger.ACTION_STATEMENT};`,
        );
      }
    }
    return schemaDdl(ddl.join("\n\n"));
  }
  // Reuse the same PostgreSQL catalog model and renderer as the existing schema tools.
  const {
    buildSchemaSnapshotSql,
    getSchemaFromSnapshot,
    renderSchemaSql,
    filterSchemaForTable,
  } = await import("ts-pg-schema-diff");
  const client = new Client({
    host: config.host,
    port: config.port ?? 5432,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl: config.tls ? { rejectUnauthorized: true, ca: config.ca } : undefined,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  });
  try {
    await client.connect();
    const result = await client.query(
      buildSchemaSnapshotSql({ includeSchemas: ["public"], tableName: table }),
    );
    const schema = await getSchemaFromSnapshot(result.rows[0]?.schema_snapshot);
    return schemaDdl(
      renderSchemaSql(
        table ? filterSchemaForTable(schema, { tableName: table }) : schema,
      ),
    );
  } finally {
    await client.end();
  }
}
