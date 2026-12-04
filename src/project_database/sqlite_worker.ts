import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";

const input = workerData as {
  filename: string;
  query?: string;
  params?: unknown[];
  backup?: string;
  create?: boolean;
};
async function run() {
  const db = new Database(input.filename, {
    timeout: 5000,
    fileMustExist: !input.create,
  });
  try {
    db.pragma("foreign_keys = ON");
    // ATTACH and extensions would let SQL reach unrelated local files.
    if (
      input.query &&
      /\b(?:attach|detach|load_extension|vacuum\s+into)\b/i.test(input.query)
    )
      throw new Error(
        "This SQLite operation is not available through the SQL tool.",
      );
    if (input.backup) {
      await db.backup(input.backup);
      return { rows: [], affectedRows: 0, truncated: false };
    }
    const statement = db.prepare(input.query ?? "SELECT 1");
    if (!statement.reader) {
      const result = statement.run(...(input.params ?? []));
      return { rows: [], affectedRows: result.changes, truncated: false };
    }
    const rows: Record<string, unknown>[] = [];
    let bytes = 0;
    let truncated = false;
    for (const row of statement.iterate(...(input.params ?? [])) as Iterable<
      Record<string, unknown>
    >) {
      const plain = JSON.parse(
        JSON.stringify(row, (_key, value) =>
          typeof value === "bigint" ? String(value) : value,
        ),
      );
      bytes += Buffer.byteLength(JSON.stringify(plain));
      if (rows.length >= 500 || bytes > 512_000) {
        truncated = true;
        break;
      }
      rows.push(plain);
    }
    return { rows, affectedRows: 0, truncated };
  } finally {
    db.close();
  }
}
run().then(
  (result) => parentPort?.postMessage({ result }),
  (error) =>
    parentPort?.postMessage({
      error: error instanceof Error ? error.message : "SQLite operation failed",
    }),
);
