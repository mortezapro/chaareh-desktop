import {
  closeDatabase,
  db,
  getDatabaseFilePaths,
  initializeDatabase,
} from "@/db";
import { apps } from "@/db/schema";
import { systemContracts } from "@/ipc/types/system";
import fs from "node:fs";
import path from "node:path";
import {
  getDefaultcharehAppsDirectory,
  getUserDataPath,
  getcharehAppsBaseDirectory,
  invalidatecharehAppsBaseDirectoryCache,
} from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
import { runningApps, stopAppByInfo } from "@/ipc/utils/process_manager";
import { appRuntimeService } from "@/ipc/services/app_runtime_service";
import { userInputRegistry } from "@/user_input/main";
import { clearLegacyWindowSessionPersistence } from "@/window_infrastructure/main/window_session";
import { settleAllSubagentsForReset } from "@/desktop-features/main/ipc/handlers/local_agent/subagents/subagent_manager";
import { deployKeyDirPath } from "@/ipc/utils/coolify_deploy_key";
import { appRunActorService } from "@/ipc/services/app_run_actor_service";
import { githubOpsActorService } from "@/ipc/services/github_ops_actor_service";
import { imageGenerationActorService } from "@/ipc/services/image_generation_actor_service";
import { imageGenerationService } from "@/ipc/services/image_generation_service";
import { coolifyDeployRegistry } from "@/coolify_deploy/controller";
import { githubOpsService } from "@/ipc/services/github_ops_service";
import { versionPreviewActorService } from "@/ipc/services/version_preview_actor_service";
import { versionPreviewService } from "@/ipc/services/version_preview_service";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

export const handleResetAll: AppContractHandler<
  typeof systemContracts.resetAll
> = async () => {
  const appRunReset = appRunActorService.beginReset();
  const subagentResetPromise = settleAllSubagentsForReset();
  let releaseSubagentReset: (() => void) | undefined;
  let appRunResetCommitted = false;
  let appRunResetCompleted = false;
  versionPreviewService.beginReset();
  githubOpsService.beginReset();
  imageGenerationService.beginReset();
  try {
    releaseSubagentReset = await subagentResetPromise;
    logger.log("start: resetting all apps and settings.");
    appRuntimeService.cleanupAll();
    // Stop all running apps first
    logger.log("stopping all running apps...");
    const runningAppIds = Array.from(runningApps.keys());
    for (const appId of runningAppIds) {
      try {
        const appInfo = runningApps.get(appId)!;
        await stopAppByInfo(appId, appInfo);
      } catch (error) {
        logger.error(`Error stopping app ${appId} during reset:`, error);
        // Continue with reset even if stopping fails
      }
    }
    logger.log("all running apps stopped.");
    await appRunReset.seal();
    await appRunActorService.disposeAllApps();
    logger.log("all app run actors disposed.");
    await githubOpsActorService.disposeAllApps();
    logger.log("all GitHub operation actors disposed.");
    await imageGenerationActorService.disposeAllApps();
    logger.log("all image generation actors disposed.");
    await coolifyDeployRegistry.disposeAll();
    logger.log("all Coolify deployment machines disposed.");
    await versionPreviewActorService.disposeAllApps();
    logger.log("all version preview actors disposed.");
    // Determine the paths of all apps in the database so that we can delete them.
    // We do the deletion last, so technically this is a TOCTOU race, but
    // it allows us to do the deletion last after removing the database
    const allAppPaths = await db.select({ appPath: apps.path }).from(apps);
    // To resolve app paths later
    const basePath = getcharehAppsBaseDirectory();
    logger.log("deleting database...");
    await userInputRegistry.settleAll();
    // 1. Drop the database by closing the singleton and deleting SQLite files
    const dbFilePaths = getDatabaseFilePaths();
    closeDatabase();
    // Closing the database is the last reversible boundary. Commit before
    // deleting any SQLite file so a partial sidecar deletion cannot reopen
    // app-run admission against a partially reset database.
    appRunReset.commit();
    appRunResetCommitted = true;
    for (const dbFilePath of dbFilePaths) {
      if (fs.existsSync(dbFilePath)) {
        await fsPromises.unlink(dbFilePath);
        logger.log(`Database file deleted: ${dbFilePath}`);
      }
    }
    // The renderer can issue IPC requests as soon as reset-all resolves (and
    // in-flight queries such as get-custom-themes may still be settling).
    // Reopen an empty, migrated database before continuing with filesystem
    // cleanup so those requests never observe the closed singleton.
    initializeDatabase();
    logger.log("database deleted.");
    logger.log("deleting settings...");
    // 2. Remove settings
    const userDataPath = getUserDataPath();
    const settingsPath = path.join(userDataPath, "user-settings.json");

    if (fs.existsSync(settingsPath)) {
      await fsPromises.unlink(settingsPath);
      logger.log(`Settings file deleted: ${settingsPath}`);
    }
    await clearLegacyWindowSessionPersistence(userDataPath);
    logger.log("Window session persistence deleted.");
    // The private halves of the Coolify deploy keys. Nothing else deletes
    // them: they are keyed by repository, not by app, so they outlive both
    // the app that generated them and the settings holding the token.
    //
    // Best-effort. Past the commit above, a throw runs neither branch of the
    // finally, so the app-run fence stays held until a restart — too much to
    // pay for a key file the filesystem happened not to release.
    try {
      await fsPromises.rm(deployKeyDirPath(), {
        recursive: true,
        force: true,
      });
      logger.log("Coolify deploy keys deleted.");
    } catch (error) {
      logger.warn("Could not delete the Coolify deploy keys:", error);
    }
    // Reset base directory cache to default, because settings are gone anyway
    invalidatecharehAppsBaseDirectoryCache();
    logger.log("settings deleted.");
    // 3. Remove all app files recursively
    // Doing this last because it's the most time-consuming and the least important
    // in terms of resetting the app state.
    logger.log("removing all app files...");
    // Delete any app paths that were in the database before we deleted it
    for (const { appPath } of allAppPaths) {
      // We don't rely on getcharehAppPath here because we've already cleared the settings
      const resolvedAppPath = path.isAbsolute(appPath)
        ? appPath
        : path.join(basePath, appPath);
      await fsPromises.rm(resolvedAppPath, {
        recursive: true,
        force: true,
      });
    }
    const charehAppPath = getDefaultcharehAppsDirectory();
    // Delete the default `chareh-apps` folder, even if the user no longer uses it
    if (fs.existsSync(charehAppPath)) {
      await fsPromises.rm(charehAppPath, { recursive: true, force: true });
      // Recreate the base directory
      await fsPromises.mkdir(charehAppPath, { recursive: true });
    }
    logger.log("all app files removed.");
    logger.log("reset all complete.");
    appRunResetCompleted = true;
  } finally {
    releaseSubagentReset?.();
    if (appRunResetCompleted) {
      appRunReset.release();
    } else if (!appRunResetCommitted) {
      appRunReset.abort();
    }
    imageGenerationService.endReset();
    githubOpsService.endReset();
    versionPreviewService.endReset();
  }
};
