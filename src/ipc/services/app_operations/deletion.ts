import { apps } from "@/db/schema";
import { appContracts } from "@/ipc/types/app";
import {
  AppDeletionInProgressError,
  appOperationCoordinator,
  type AppOperationDeletion,
} from "@/ipc/services/app_operation_coordinator";
import { endRecordingForApp } from "@/ipc/services/recording_registry";
import { forgetAppRecordedDrafts } from "@/ipc/services/recorded_test_drafts";
import {
  deleteTempTestBranch,
  trackedBranchId,
} from "@/ipc/utils/neon_test_branch";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { appRunActorService } from "@/ipc/services/app_run_actor_service";
import { appDeletionQueue } from "@/ipc/services/app_deletion_queue";
import type { AppContractHandler } from "./handler_types";
import {
  DeleteAppByIdOptions,
  deleteAppByIdExclusive,
} from "./deletion_commit";
import { logger } from "./logging";

export async function deleteAppById(
  appId: number,
  options: DeleteAppByIdOptions = {},
): Promise<void> {
  // Close coordinator admission before waiting for the global deletion queue
  // or recorder teardown. Otherwise a recording can enter while this app's
  // delete is queued behind another app, then hold the resources this deletion
  // needs until the session is explicitly stopped or times out.
  let appOperationDeletion: AppOperationDeletion;
  try {
    appOperationDeletion = appOperationCoordinator.beginAppDeletion(appId);
  } catch (error) {
    if (error instanceof AppDeletionInProgressError) {
      throw new charehError(
        "This app is already being deleted.",
        charehErrorKind.Precondition,
        { cause: error },
      );
    }
    throw error;
  }
  let deletedRow: typeof apps.$inferSelect | null = null;
  try {
    // A recording session already admitted before the fence holds this app's
    // resources until it ends. Stop that admitted owner before the exclusive
    // path drains the coordinator; nothing here needs the dev server back.
    const { envRestored } = await endRecordingForApp(appId, "app-stopped", {
      skipRestart: true,
    });
    if (!envRestored) {
      // The app directory is about to be removed, so a stale `.env.local`
      // inside it goes with it — this is diagnosis, not a refusal.
      logger.warn(
        `App ${appId}: isolation teardown couldn't restore .env.local before deletion`,
      );
    }

    // A teardown that couldn't restore the environment deliberately KEEPS the
    // temporary Neon branch, because the app row still records its id and the
    // startup sweep can reconcile it later. Deleting that row is what would
    // strand it, so the id has to come off the row — that also covers a
    // recording that ended long before this delete.
    //
    // Reported back by the exclusive path from the row it is about to delete,
    // rather than snapshotted here: the deletion fence above makes this the
    // final branch id admitted work could have persisted.
    const appRunDeletion = appRunActorService.beginAppDeletion(appId);
    let appRunDeletionCommitted = false;
    try {
      deletedRow = await appDeletionQueue.run(() =>
        deleteAppByIdExclusive(appId, options, appOperationDeletion, {
          seal: () => appRunDeletion.seal(),
          commit: () => {
            appRunDeletion.commit();
            appRunDeletionCommitted = true;
          },
        }),
      );
    } finally {
      if (appRunDeletionCommitted) {
        appRunDeletion.release();
      } else {
        appRunDeletion.abort();
      }
    }
  } finally {
    appOperationDeletion.release();
  }

  // The app row is gone, so nothing will ever ask for its parked draft or its
  // remembered spec writes again. Past the throw above on purpose, same as the
  // branch cleanup below: a deletion that failed leaves a live app whose
  // recording the user can still save.
  forgetAppRecordedDrafts(appId);

  // Only after the deletion has committed — the throw above skips this. Doing
  // it earlier means a deletion that then fails leaves a live app pointed at a
  // database that no longer exists, which is worse than the leak it prevents.
  // Keyed on the tracked branch alone, NOT on the project id also being
  // present. An app unlinked from Neon after a recording still has a live
  // branch in the user's account, and requiring the project id here treated
  // exactly that case as "nothing to clean up" — the row went away and the
  // branch became unreachable without a word. `deleteTempTestBranch` reports
  // that state as a failure, which is what reaches the user below.
  const strandedMarker = deletedRow?.neonTestBranchId ?? null;
  if (strandedMarker && deletedRow) {
    // The row is gone, so nothing can reconcile this later. Logged loudly
    // rather than failing a deletion that has already happened — and named by
    // its branch id, since the stored value may be the cleanup-only marker
    // wrapping one and nobody can find that in Neon.
    const stranded = (detail: string) =>
      logger.error(
        `App ${appId} was deleted but its temporary Neon branch ${trackedBranchId(strandedMarker)} could not be removed; it must be deleted manually: ${detail}`,
      );
    try {
      // Both outcomes matter here. A rejection is the rare one; the ordinary
      // failure resolves false, because `deleteTempTestBranch` is best-effort
      // and normally leaves the id on the row for the startup sweep to retry —
      // a sweep that will find nothing now that the row is deleted. Treating
      // that as success is what loses the branch silently.
      if (!(await deleteTempTestBranch(deletedRow))) {
        stranded(
          deletedRow.neonProjectId
            ? "Neon rejected the delete"
            : "the app was no longer linked to a Neon project, so چاره could not address the branch",
        );
      }
    } catch (error) {
      stranded(String(error));
    }
  }
}

export const handleDeleteApp: AppContractHandler<
  typeof appContracts.deleteApp
> = async (_, params) => {
  await deleteAppById(params.appId);
};

export const handleDeleteApps: AppContractHandler<
  typeof appContracts.deleteApps
> = async (_, params) => {
  const results: {
    appId: number;
    success: boolean;
    error?: string;
  }[] = [];

  await Promise.all(
    params.appIds.map(async (appId) => {
      try {
        await deleteAppById(appId);
        results.push({ appId, success: true });
      } catch (error: any) {
        logger.error(`Error deleting app ${appId} in bulk delete:`, error);
        results.push({
          appId,
          success: false,
          error: error?.message ?? String(error),
        });
      }
    }),
  );

  return { results };
};
