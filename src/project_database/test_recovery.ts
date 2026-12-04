import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { safeStorage } from "electron";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { apps, projectDatabaseTestSessions } from "@/db/schema";
import { getcharehAppPath } from "@/paths/paths";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { assertMutationPathAllowed } from "@/ipc/utils/path_utils";

const activeSessions = new Set<number>();
// Caller owns runtime-config, runtime, provider and app-path for the session.
export async function beginDatabaseTestSession(
  appId: number,
  snapshot: string | null,
  temporaryDirectory?: string,
) {
  if (!safeStorage.isEncryptionAvailable())
    throw new charehError(
      "Secure storage is required for crash-safe database test isolation.",
      charehErrorKind.Precondition,
    );
  await db.insert(projectDatabaseTestSessions).values({
    appId,
    encryptedSnapshot: safeStorage
      .encryptString(JSON.stringify(snapshot))
      .toString("base64"),
    temporaryDirectory,
  });
  activeSessions.add(appId);
}
export async function finishDatabaseTestSession(appId: number) {
  await db
    .delete(projectDatabaseTestSessions)
    .where(eq(projectDatabaseTestSessions.appId, appId));
  activeSessions.delete(appId);
}
export function releaseDatabaseTestSession(appId: number) {
  activeSessions.delete(appId);
}
export async function removeTestDatabaseDirectory(directory: string) {
  const resolved = path.resolve(directory);
  const relative = path.relative(path.resolve(os.tmpdir()), resolved);
  if (!/^chareh-database-test-[^\\/]+$/.test(relative))
    throw new charehError(
      "Invalid temporary database directory",
      charehErrorKind.Validation,
    );
  await fs.rm(resolved, { recursive: true, force: true });
}
// Called within an already admitted runtime start, before reading .env.local.
export async function recoverDatabaseTestSession(
  appId: number,
  options: { allowLegacyReconnect?: boolean } = {},
) {
  const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
  if (app?.databaseNeedsReconnect && !options.allowLegacyReconnect)
    throw new charehError(
      "This project's previous database integration has been removed. Configure SQLite, MySQL or PostgreSQL and migrate the project's code and data before starting it.",
      charehErrorKind.Precondition,
    );
  if (activeSessions.has(appId)) return;
  const [session] = await db
    .select()
    .from(projectDatabaseTestSessions)
    .where(eq(projectDatabaseTestSessions.appId, appId));
  if (!session) return;
  try {
    if (!app) return;
    const snapshot: unknown = JSON.parse(
      safeStorage.decryptString(
        Buffer.from(session.encryptedSnapshot, "base64"),
      ),
    );
    if (snapshot !== null && typeof snapshot !== "string")
      throw new Error("Invalid snapshot");
    const filename = path.join(getcharehAppPath(app.path), ".env.local");
    await assertMutationPathAllowed({
      appPath: getcharehAppPath(app.path),
      relativePath: ".env.local",
    });
    if (snapshot === null) await fs.rm(filename, { force: true });
    else await fs.writeFile(filename, snapshot, { mode: 0o600 });
    if (session.temporaryDirectory)
      await removeTestDatabaseDirectory(session.temporaryDirectory);
    await finishDatabaseTestSession(appId);
  } catch {
    throw new charehError(
      "Could not restore the project's database settings after an interrupted test. Unlock secure storage and retry before starting the project.",
      charehErrorKind.Precondition,
    );
  }
}
