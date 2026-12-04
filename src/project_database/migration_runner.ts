import type { ProjectDatabaseProvider } from "@/shared/project_database";

/** Standalone project code: it runs on Node without Electron or Chareh. */
export function migrationRunnerSource(
  provider: ProjectDatabaseProvider,
): string {
  const connection =
    provider === "sqlite"
      ? `const { default: Database } = await import("better-sqlite3");
const { mkdirSync } = await import("node:fs");
mkdirSync(path.dirname(url), { recursive: true });
const connection = new Database(url);
connection.pragma("foreign_keys = ON");
const execute = async (sql, params = []) => { const statement = connection.prepare(sql); return statement.reader ? statement.all(...params) : statement.run(...params); };
const close = async () => connection.close();`
      : provider === "mysql"
        ? `const { default: mysql } = await import("mysql2/promise");
const connection = await mysql.createConnection({ uri: url, ssl, multipleStatements: false });
const execute = async (sql, params = []) => (await connection.query(sql, params))[0];
const close = () => connection.end();`
        : `const { default: pg } = await import("pg");
const connection = new pg.Client({ connectionString: url, ssl, statement_timeout: 15000 });
await connection.connect();
const execute = async (sql, params = []) => (await connection.query({ text: sql, values: params, queryMode: "extended" })).rows;
const close = () => connection.end();`;
  const placeholder = provider === "postgres" ? "$1" : "?";
  const placeholder2 = provider === "postgres" ? "$2" : "?";
  return `// Generated database migration runner. Review SQL before applying it to production.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const ssl = process.env.DATABASE_TLS === "true" ? { rejectUnauthorized: true, ...(process.env.DATABASE_CA_BASE64 ? { ca: Buffer.from(process.env.DATABASE_CA_BASE64, "base64").toString("utf8") } : {}) } : undefined;
${connection}
try {
  await execute("CREATE TABLE IF NOT EXISTS __chareh_migrations (checksum VARCHAR(64) PRIMARY KEY, state VARCHAR(16) NOT NULL)");
  const directory = path.resolve("database/migrations/${provider}");
  for (const file of (await fs.readdir(directory)).filter((name) => /^\\d{16}_[a-f0-9]{64}\\.sql$/.test(name)).sort()) {
    const sql = await fs.readFile(path.join(directory, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    if (!file.endsWith("_" + checksum + ".sql")) throw new Error("Migration checksum mismatch");
    const [existing] = await execute("SELECT state FROM __chareh_migrations WHERE checksum = ${placeholder}", [checksum]);
    if (existing?.state === "applied") continue;
    if (existing) throw new Error("Interrupted migration: inspect the database before retrying");
    await execute("INSERT INTO __chareh_migrations(checksum, state) VALUES (${placeholder}, ${placeholder2})", [checksum, "pending"]);
    await execute(sql);
    await execute("UPDATE __chareh_migrations SET state = ${placeholder} WHERE checksum = ${placeholder2}", ["applied", checksum]);
    console.log("Applied " + file);
  }
} finally { await close(); }
`;
}
