import { db } from "@/db";
import { apps, chats, versions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import path from "node:path";
import { getcharehAppPath, isAppLocationAccessible } from "@/paths/paths";
// Import our utility modules
import {
  sanitizeAppDisplayName,
  slugifyAppFolderName,
} from "@/shared/app_names";
import { resolveUniqueFolderName } from "@/ipc/utils/app_name_resolution";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import { readSettings } from "@/main/settings";
import { assertNoActiveRecording } from "@/ipc/services/recording_registry";
import { createFromTemplate } from "@/ipc/handlers/createFromTemplate";
import { getInitialChatModeForNewChat } from "@/ipc/handlers/chat_mode_resolution";
import { ensurecharehGitignored } from "@/ipc/handlers/gitignoreUtils";
import { gitService } from "@/ipc/services/git_service";
import { firstPromptCreationRegistry } from "@/ipc/services/first_prompt_creation_service";
import {
  isTestBranchCleanupOnly,
  restoreAppFromTestBranch,
} from "@/ipc/utils/neon_test_branch";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { queryInvalidationBus } from "@/window_infrastructure/main/query_invalidation_bus";
import { safeGithubOpsErrorMessage } from "@/ipc/services/github_ops_safe_error";
import type { AppContractHandler } from "./handler_types";
import { deleteAppById } from "./deletion";
import { logger } from "./logging";
import { copyDir } from "./copy_directory";

export const MAX_COPY_APP_ERROR_MESSAGE_LENGTH = 2_000;

export const COPY_APP_ERROR_TRUNCATION_NOTICE = "\n… [error details truncated]";

export function formatCopyAppDirectoryError(error: unknown): string {
  const summary = "Failed to copy app directory.";
  // Filesystem errors commonly contain the useful errno/reason alongside full
  // local paths. Reuse the hardened renderer projection so the cause is useful
  // without exposing paths, credentials, remotes, or unbounded output.
  const details = safeGithubOpsErrorMessage(error, "");
  if (!details) return summary;

  const message = `${summary}\n${details}`;
  if (message.length <= MAX_COPY_APP_ERROR_MESSAGE_LENGTH) return message;
  return `${message.slice(
    0,
    MAX_COPY_APP_ERROR_MESSAGE_LENGTH - COPY_APP_ERROR_TRUNCATION_NOTICE.length,
  )}${COPY_APP_ERROR_TRUNCATION_NOTICE}`;
}

export const handleCreateApp: AppContractHandler<
  typeof appContracts.createApp
> = async (event, params) => {
  if (params.firstPromptCreationOperationId) {
    firstPromptCreationRegistry.track(
      params.firstPromptCreationOperationId,
      event.sender,
    );
  }
  let app!: typeof apps.$inferSelect;
  let fullAppPath!: string;
  try {
    const appName = sanitizeAppDisplayName(params.name);

    // The display name the user typed conflicting is a hard error (they can
    // pick another); folder collisions below auto-resolve with a suffix.
    const nameConflict = await db.query.apps.findFirst({
      where: eq(apps.name, appName),
    });
    if (nameConflict) {
      throw new charehError(
        `An app named "${appName}" already exists.`,
        charehErrorKind.Conflict,
      );
    }

    const appPath = await resolveUniqueFolderName(
      slugifyAppFolderName(appName),
    );
    fullAppPath = getcharehAppPath(appPath);

    if (!isAppLocationAccessible(fullAppPath)) {
      throw new Error(
        `The path ${fullAppPath} is inaccessible. Please check your custom apps folder setting.`,
      );
    }

    // Create a new app
    const settings = readSettings();
    [app] = await db
      .insert(apps)
      .values({
        name: appName,
        path: appPath,
        needsAppBlueprint: settings.enableAppBlueprint,
        // Opt newly created apps into E2E testing when the user has enabled
        // the "testing for new apps" setting. Otherwise fall back to the
        // column default (off).
        testingEnabled: settings.enableTestingForNewApps ?? false,
      })
      .returning();
  } catch (error) {
    if (params.firstPromptCreationOperationId) {
      firstPromptCreationRegistry.commit(params.firstPromptCreationOperationId);
    }
    throw error;
  }

  const cleanupFirstPromptCreation = async () => {
    try {
      await deleteAppById(app.id, {
        allowMissing: true,
        knownAppPath: fullAppPath,
        publishDisposal: false,
      });
    } finally {
      queryInvalidationBus.publish([{ family: "apps" }, { family: "chats" }]);
    }
  };

  try {
    const initialChatMode = await getInitialChatModeForNewChat(
      params.initialChatMode,
    );

    // Create an initial chat for this app
    const [chat] = await db
      .insert(chats)
      .values({
        appId: app.id,
        chatMode: initialChatMode,
      })
      .returning();

    await createFromTemplate({
      fullAppPath,
      templateId: params.empty ? null : undefined,
    });

    // Ensure `.chareh/` is gitignored before the initial commit so the agent's
    // later `ensurecharehGitignored` call is a no-op and the app stays clean.
    // Otherwise the first template swap (e.g. from app-blueprint approval)
    // fails the clean-working-tree check.
    await ensurecharehGitignored(fullAppPath);

    // Initialize git repo and create first commit
    const commitHash = await gitService.initRepoWithInitialCommit({
      path: fullAppPath,
    });

    // Update chat with initial commit hash
    await db
      .update(chats)
      .set({
        initialCommitHash: commitHash,
      })
      .where(eq(chats.id, chat.id));

    const result = {
      app: { ...app, resolvedPath: fullAppPath },
      chatId: chat.id,
    };
    return result;
  } finally {
    if (params.firstPromptCreationOperationId) {
      await firstPromptCreationRegistry.complete(
        params.firstPromptCreationOperationId,
        cleanupFirstPromptCreation,
      );
    }
  }
};

export const handleCopyApp: AppContractHandler<
  typeof appContracts.copyApp
> = async (_, params) => {
  const { appId, withHistory } = params;
  const newAppName = sanitizeAppDisplayName(params.newAppName);

  // The copy waits on the app's runtime-config claim so a recording's isolated
  // `.env.local` is never what gets copied. A recording holds that claim for
  // its whole session, so without this the dialog would spin behind it for up
  // to 30 minutes with nothing explaining the wait.
  assertNoActiveRecording(appId, "duplicate this app");

  // Refusing an active recording isn't enough: a session whose teardown
  // FAILED leaves no active recording but a raw branch marker on the row and
  // an `.env.local` that may still point at the temporary branch. Copying
  // that produces an app with no marker of its own — nothing can reconcile
  // it, and it talks to a database that gets deleted out from under it.
  // Recover first, exactly as a recording start does; if that fails, refuse
  // rather than duplicate an app into an unrecoverable state.
  //
  // Before coordinator admission because `restoreAppFromTestBranch` takes the
  // same per-app claims this handler is about to hold. The recheck under
  // those claims happens below, once the row can't move.
  const appBeforeCopy = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });
  if (appBeforeCopy?.neonTestBranchId) {
    let restored = false;
    try {
      restored = await restoreAppFromTestBranch(appBeforeCopy);
    } catch (error) {
      logger.error(
        `App ${appId}: failed to recover a prior test branch before duplicating: ${error}`,
      );
    }
    if (!restored) {
      throw new charehError(
        "چاره couldn't restore this app's real database settings from a previous test or recording session. Retry after checking the Neon connection.",
        charehErrorKind.Precondition,
      );
    }
  }

  // 1. Check if an app with the new name already exists. The user typed
  // this name, so a conflict is a hard error; folder collisions below
  // auto-resolve with a suffix (two distinct names can share a slug).
  const existingApp = await db.query.apps.findFirst({
    where: eq(apps.name, newAppName),
  });

  if (existingApp) {
    throw new charehError(
      `An app named "${newAppName}" already exists.`,
      charehErrorKind.Conflict,
    );
  }

  return appOperationCoordinator.run(
    {
      appId,
      operation: "copy-app",
      resources: [
        readAppResource("app-path"),
        readAppResource("runtime-config"),
      ],
      // Repeated here so the refusal is atomic with admission. The preflight
      // above still runs first — it has to precede `restoreAppFromTestBranch`,
      // which takes these same claims — but a recording can start in the gap
      // between the two, and only this one can't be raced.
      refuseWhenRecording: "duplicate this app",
    },
    async () => {
      // 2. Find the original app while its path and runtime configuration are
      // stable. Recording temporarily rewrites `.env.local`; waiting for its
      // write claim prevents that isolated credential set from being copied
      // into a new app that has no recovery metadata.
      const originalApp = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });

      if (!originalApp) {
        throw new charehError(
          "Original app not found.",
          charehErrorKind.NotFound,
        );
      }

      // The recovery above ran before admission, so a test run could have
      // started and failed in the window since. A cleanup-only marker is
      // fine — it means the env is real and only the remote branch is still
      // pending deletion. A raw one means `.env.local` may still target the
      // temporary branch, which is exactly what must not be copied.
      if (
        originalApp.neonTestBranchId &&
        !isTestBranchCleanupOnly(originalApp.neonTestBranchId)
      ) {
        throw new charehError(
          "چاره couldn't restore this app's real database settings from a previous test or recording session. Retry after checking the Neon connection.",
          charehErrorKind.Precondition,
        );
      }

      const newFolderName = await resolveUniqueFolderName(
        slugifyAppFolderName(newAppName),
      );
      const originalAppPath = getcharehAppPath(originalApp.path);
      const newAppPath = getcharehAppPath(newFolderName);

      if (!isAppLocationAccessible(newAppPath)) {
        throw new Error(
          `The path ${newAppPath} is inaccessible. Please check your custom apps folder setting.`,
        );
      }

      // 3. Copy the app folder
      try {
        await copyDir(
          originalAppPath,
          newAppPath,
          (source: string) => {
            if (!withHistory && path.basename(source) === ".git") {
              return false;
            }
            return true;
          },
          { excludeNodeModules: true },
        );
      } catch (error) {
        logger.error("Failed to copy app directory:", error);
        throw new charehError(
          formatCopyAppDirectoryError(error),
          charehErrorKind.External,
          { cause: error },
        );
      }

      if (!withHistory) {
        // Initialize git repo and create first commit
        await gitService.initRepoWithInitialCommit({ path: newAppPath });
      }

      // 4. Create a new app entry in the database
      const [newDbApp] = await db
        .insert(apps)
        .values({
          name: newAppName,
          path: newFolderName,
          // Explicitly set these to null because we don't want to copy them over.
          // Note: we could just leave them out since they're nullable field, but this
          // is to make it explicit we intentionally don't want to copy them over.
          githubOrg: null,
          githubRepo: null,
          installCommand: originalApp.installCommand,
          startCommand: originalApp.startCommand,
        })
        .returning();

      if (withHistory) {
        const originalVersionMetadata = await db.query.versions.findMany({
          where: eq(versions.appId, appId),
        });
        const copiedVersionMetadata = originalVersionMetadata
          .filter((version) => version.isFavorite || version.note)
          .map((version) => ({
            appId: newDbApp.id,
            commitHash: version.commitHash,
            // neonDbTimestamp intentionally omitted: duplicated apps get their
            // own Neon branches, so snapshot timestamps from the original app
            // do not apply.
            isFavorite: version.isFavorite,
            note: version.note,
          }));

        if (copiedVersionMetadata.length > 0) {
          await db.insert(versions).values(copiedVersionMetadata);
        }
      }

      return { app: newDbApp };
    },
  );
};
