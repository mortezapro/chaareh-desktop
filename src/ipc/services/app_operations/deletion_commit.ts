import { db } from "@/db";
import { apps, chats } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getcharehAppPath } from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
import { type AppOperationDeletion } from "@/ipc/services/app_operation_coordinator";
import { runningApps, stopAppByInfo } from "@/ipc/utils/process_manager";
import { appRuntimeService } from "@/ipc/services/app_runtime_service";
import { getPtySessionManager } from "@/ipc/utils/pty_session_manager";
import { userInputRegistry } from "@/user_input/main";
import {
  blockSubagentAdmissionsForChat,
  settleSubagentsForChatDeletion,
} from "@/desktop-features/main/ipc/handlers/local_agent/subagents/subagent_manager";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { entityDisposalBus } from "@/window_infrastructure/main/entity_disposal_bus";
import { appRunActorService } from "@/ipc/services/app_run_actor_service";
import { githubOpsActorService } from "@/ipc/services/github_ops_actor_service";
import {
  imageGenerationActorService,
  type ImageGenerationDeletionFence,
} from "@/ipc/services/image_generation_actor_service";
import { coolifyDeployRegistry } from "@/coolify_deploy/controller";
import { githubOpsService } from "@/ipc/services/github_ops_service";
import { versionPreviewActorService } from "@/ipc/services/version_preview_actor_service";
import {
  beginChatActorDeletion,
  settleChatActorsForDeletion,
  waitForChatActorIdle,
} from "@/ipc/services/chat_actor_deletion_service";
import { blockNewStreamsForApp } from "@/ipc/handlers/chat_stream_handlers";
import { beginAppChatDeletion } from "@/ipc/services/app_chat_creation_fence";
import { logger } from "./logging";

export interface DeleteAppByIdOptions {
  allowMissing?: boolean;
  knownAppPath?: string;
  publishDisposal?: boolean;
}

export async function removeAppFiles(
  appId: number,
  appPath: string,
): Promise<void> {
  try {
    // Use built-in retries because a dev server we just killed may still be
    // flushing writes to `.next/` or node_modules for a brief window — that
    // races with rm and surfaces as ENOTEMPTY/EBUSY without retries.
    await fsPromises.rm(appPath, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  } catch (error: any) {
    logger.error(`Error deleting app files for app ${appId}:`, error);
    throw new Error(
      `App deleted from database, but failed to delete app files. Please delete app files from ${appPath} manually.\n\nError: ${error.message}`,
    );
  }
}

/**
 * Resolves to the app row as it stood under the deletion lock immediately
 * before it was removed — the last point at which a concurrently-started
 * recording could still have written a new temporary Neon branch id onto it.
 * Null when there was no row to delete.
 */
export async function deleteAppByIdExclusive(
  appId: number,
  options: DeleteAppByIdOptions = {},
  appOperationDeletion: AppOperationDeletion,
  appRunDeletion: {
    seal(): Promise<void>;
    commit(): void;
  },
): Promise<typeof apps.$inferSelect | null> {
  let versionPreviewDeletionStarted = false;
  let githubDeletionStarted = false;
  let coolifyDeletionStarted = false;
  let releaseStreamAdmissionBlock: (() => void) | undefined;
  let imageGenerationDeletion: ImageGenerationDeletionFence | undefined;
  let releaseChatCreation: (() => void) | undefined;
  const releaseChatActorAdmission: (() => void)[] = [];
  const releaseSubagentAdmission: (() => void)[] = [];
  let deletionCommitted = false;
  let imageGenerationCleanupFailed = false;
  let imageGenerationCleanupError: unknown;
  let deletedRow: typeof apps.$inferSelect | null = null;
  try {
    versionPreviewActorService.beginAppDeletion(appId);
    versionPreviewDeletionStarted = true;
    releaseStreamAdmissionBlock = blockNewStreamsForApp(appId);
    githubOpsService.beginAppDeletion(appId);
    githubDeletionStarted = true;
    coolifyDeployRegistry.beginAppDeletion(appId);
    coolifyDeletionStarted = true;
    imageGenerationDeletion =
      imageGenerationActorService.beginAppDeletion(appId);
    releaseChatCreation = beginAppChatDeletion(appId);

    // Below the fences, not among them: draining a running deploy waits, and
    // every fence above has to be held before anything is allowed to wait.
    await coolifyDeployRegistry.dispose(appId);
    await versionPreviewActorService.prepareAppDeletion(appId);
    await imageGenerationActorService.prepareAppDeletion(
      imageGenerationDeletion,
    );
    await appOperationDeletion.drain();
    // Actor cancellation can wait for an in-flight stream to finish writes.
    // Coordinator and actor admission are closed before either snapshot, so a
    // late child or turn cannot enter behind deletion.
    const appChats = await appOperationDeletion.runExclusive(() =>
      db.select({ id: chats.id }).from(chats).where(eq(chats.appId, appId)),
    );
    releaseChatActorAdmission.push(
      ...appChats.map(({ id: chatId }) => beginChatActorDeletion(chatId)),
    );
    releaseSubagentAdmission.push(
      ...appChats.map(({ id: chatId }) =>
        blockSubagentAdmissionsForChat(chatId),
      ),
    );
    for (const { id: chatId } of appChats) {
      releaseSubagentAdmission.push(
        await settleSubagentsForChatDeletion(chatId),
      );
    }
    await Promise.all(
      appChats.map(({ id: chatId }) =>
        waitForChatActorIdle(chatId, { cancelActive: true }),
      ),
    );

    const { appPath, doomedRow } = await appOperationDeletion.runExclusive(
      async () => {
        const app = await db.query.apps.findFirst({
          where: eq(apps.id, appId),
        });

        if (!app) {
          if (options.allowMissing && options.knownAppPath) {
            await appRunDeletion.seal();
            appRunDeletion.commit();
            deletionCommitted = true;
            return { appPath: options.knownAppPath, doomedRow: null };
          }
          throw new charehError("App not found", charehErrorKind.NotFound);
        }

        if (runningApps.has(appId)) {
          const appInfo = runningApps.get(appId)!;
          try {
            logger.log(`Stopping app ${appId} before deletion.`);
            await stopAppByInfo(appId, appInfo);
          } catch (error: any) {
            logger.error(`Error stopping app ${appId} before deletion:`, error);
            // Continue with deletion even if stopping fails
          }
        }

        await appRunDeletion.seal();
        // Re-read rather than reuse `app` from the top of this lock: the stop
        // above can clear the temporary-branch columns on its way out, and a
        // delete that queued behind a still-ending recording can arrive here with
        // an id that only landed on the row after that first read. This is the
        // last moment the row exists, so it is the only reading that can't go
        // stale before the delete.
        const doomedRow = await db.query.apps.findFirst({
          where: eq(apps.id, appId),
        });
        try {
          await db.delete(apps).where(eq(apps.id, appId));
          appRunDeletion.commit();
          deletionCommitted = true;
          // Note: Associated chats will cascade delete
          if (options.publishDisposal !== false) {
            for (const { id: chatId } of appChats) {
              entityDisposalBus.publish({ kind: "chat", id: chatId });
            }
            entityDisposalBus.publish({ kind: "app", id: appId });
          }
        } catch (error: any) {
          logger.error(`Error deleting app ${appId} from database:`, error);
          throw new charehError(
            `Failed to delete app from database: ${error.message}`,
            charehErrorKind.External,
          );
        }
        return {
          appPath: getcharehAppPath(app.path),
          doomedRow: doomedRow ?? null,
        };
      },
    );
    deletedRow = doomedRow;

    const actorCleanup = await Promise.allSettled([
      versionPreviewActorService.disposeApp(appId),
      githubOpsActorService.disposeApp(appId),
      appRunActorService.disposeApp(appId),
      ...appChats.map(({ id: chatId }) => userInputRegistry.settleChat(chatId)),
      ...appChats.map(({ id: chatId }) => settleChatActorsForDeletion(chatId)),
    ]);
    for (const result of actorCleanup) {
      if (result.status === "rejected") {
        logger.warn(
          `Post-deletion actor cleanup failed for app ${appId}`,
          result.reason,
        );
      }
    }

    // Clear logs for this app to prevent memory leak
    appRuntimeService.clearRuntimeLogs(appId);
    getPtySessionManager().killForApp(appId);
    appRuntimeService.cleanup(appId);
    try {
      await removeAppFiles(appId, appPath);
    } catch (error) {
      // Database deletion is the authoritative state transition. A failed
      // best-effort filesystem cleanup must not make renderers treat the
      // already-deleted app as retryable or suppress contract invalidations.
      logger.warn(
        `App ${appId} was deleted, but its files require manual cleanup`,
        error,
      );
    }
  } finally {
    for (const release of releaseSubagentAdmission) release();
    for (const release of releaseChatActorAdmission) release();
    releaseChatCreation?.();
    try {
      if (imageGenerationDeletion) {
        try {
          await imageGenerationActorService.finishAppDeletion(
            imageGenerationDeletion,
            deletionCommitted,
          );
        } catch (error) {
          if (deletionCommitted) {
            logger.warn(
              `Post-deletion image-generation cleanup failed for app ${appId}`,
              error,
            );
          } else {
            imageGenerationCleanupFailed = true;
            imageGenerationCleanupError = error;
          }
        }
      }
    } finally {
      try {
        if (githubDeletionStarted) githubOpsService.endAppDeletion(appId);
        if (coolifyDeletionStarted) coolifyDeployRegistry.endAppDeletion(appId);
      } finally {
        try {
          if (versionPreviewDeletionStarted) {
            versionPreviewActorService.endAppDeletion(appId);
          }
        } finally {
          releaseStreamAdmissionBlock?.();
        }
      }
    }
  }
  if (imageGenerationCleanupFailed) throw imageGenerationCleanupError;
  return deletedRow;
}
