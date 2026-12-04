import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { runningApps } from "@/ipc/utils/process_manager";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { TrustedAppHandler } from "./handler_types";

export const handleTestGetAppProcessId: TrustedAppHandler = async (
  _event,
  { appName }: { appName: string },
) => {
  const appRecord = await db.query.apps.findFirst({
    where: eq(apps.name, appName),
  });
  if (!appRecord) throw new Error(`No app found for name=${appName}`);
  return runningApps.get(appRecord.id)?.processId ?? null;
};

export const handleTestSetNeedsAppBlueprint: TrustedAppHandler = async (
  _event,
  { appName, value }: { appName: string; value: boolean },
) => {
  const result = await db
    .update(apps)
    .set({ needsAppBlueprint: value })
    .where(eq(apps.name, appName))
    .returning({ id: apps.id });
  if (result.length === 0) {
    throw new Error(`No app found for name=${appName}`);
  }
};

export const handleTestSetNeonAuthFixture: TrustedAppHandler = async (
  _event,
  { appName }: { appName: string },
) => {
  // apps.name is not unique, so resolve and assert BEFORE writing: an
  // update-then-check has already overwritten every matching row's Neon
  // columns by the time it throws, and nothing rolls that back.
  const matches = await db
    .select({ id: apps.id })
    .from(apps)
    .where(eq(apps.name, appName));
  if (matches.length !== 1) {
    throw new charehError(
      `Expected exactly one app named ${appName}, but matched ${matches.length}`,
      charehErrorKind.Validation,
    );
  }
  const updated = await db
    .update(apps)
    .set({
      neonProjectId: "test-project-id",
      neonDevelopmentBranchId: "test-development-branch-id",
      neonActiveBranchId: "test-development-branch-id",
      neonDevelopmentAuthCookieSecret: "test-cookie-secret",
    })
    .where(eq(apps.id, matches[0].id))
    .returning({ id: apps.id });
  // The row can be deleted between the lookup and the write; a zero-row
  // update would otherwise report success and leave the E2E to fail later
  // on a fixture that was never applied.
  if (updated.length !== 1) {
    throw new charehError(
      `App ${appName} was deleted before the Neon auth fixture was applied`,
      charehErrorKind.NotFound,
    );
  }
};
