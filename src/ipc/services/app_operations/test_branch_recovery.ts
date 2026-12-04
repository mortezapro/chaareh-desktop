import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  isTestBranchCleanupOnly,
  restoreAppFromTestBranch,
} from "@/ipc/utils/neon_test_branch";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { logger } from "./logging";

/**
 * Gate a relaunch on the app being back on its real database.
 *
 * Only Restart used to check this, so a user who hit the refusal could press
 * Run instead and bring the app up against the temporary test branch — the
 * exact outcome the check exists to prevent. And refusing on its own was a dead
 * end: چاره wrote the swapped `.env.local` and offered no way to put the
 * original back. So retry the restore first — the same recovery the startup
 * sweep performs — and only refuse when that fails too.
 */
export async function ensureAppOffTestBranch(appId: number): Promise<void> {
  const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
  if (!app) {
    return;
  }

  // The database row is the single crash-safe gate. It survives exactly the
  // restart where startup reconciliation may have failed and left the app
  // pointed at this durable branch id.
  if (!app.neonTestBranchId) {
    return;
  }

  const cleanupOnly = isTestBranchCleanupOnly(app.neonTestBranchId);
  let restored = false;
  try {
    restored = await restoreAppFromTestBranch(app);
  } catch (error) {
    logger.error(
      `App ${appId}: retrying the .env.local restore before relaunch failed: ${error}`,
    );
  }
  if (restored || cleanupOnly) {
    // Cleanup-only means `.env.local` was durably recorded as safe before the
    // remote delete was attempted. A Neon/API cleanup outage must not block a
    // relaunch, even if this best-effort retry itself threw.
    return;
  }
  throw new charehError(
    "چاره couldn't restore this app's real database settings after recording, so starting it now would run against the temporary test branch. Check your Neon connection, then try again so چاره can finish recovery.",
    charehErrorKind.Precondition,
  );
}
