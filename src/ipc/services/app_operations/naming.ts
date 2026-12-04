import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import fs from "node:fs";
import path from "node:path";
import { getcharehAppPath } from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
// Import our utility modules
import {
  sanitizeAppDisplayName,
  slugifyAppFolderName,
  validateAppFolderName,
} from "@/shared/app_names";
import {
  resolveUniqueAppName,
  resolveUniqueFolderName,
} from "@/ipc/utils/app_name_resolution";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import { runningApps, stopAppByInfo } from "@/ipc/utils/process_manager";
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";
import { copyDir } from "./copy_directory";

export async function renameDirectoryWithCaseHop(
  fromPath: string,
  toPath: string,
) {
  const tempPath = path.join(
    path.dirname(fromPath),
    `.chareh-rename-${path.basename(fromPath)}-${process.pid}-${Date.now()}`,
  );
  await fsPromises.rename(fromPath, tempPath);
  try {
    await fsPromises.rename(tempPath, toPath);
  } catch (error) {
    try {
      await fsPromises.rename(tempPath, fromPath);
    } catch (rollbackError) {
      logger.error(
        `Failed to restore ${fromPath} after case-hop rename failure:`,
        rollbackError,
      );
    }
    throw error;
  }
}

export const handleRenameApp: AppContractHandler<
  typeof appContracts.renameApp
> = async (_, params) => {
  const { appId, autoResolveConflicts } = params;
  return appOperationCoordinator.run(
    {
      appId,
      operation: "rename-app",
      resources: ["app-path", "repository", "runtime"],
      // A rename stops the dev server and moves the directory the recording
      // is capturing against. Refusing beats queueing behind the session's
      // whole-lifetime claims, which the coordinator would do with no timeout.
      refuseWhenRecording: "rename this app",
    },
    async () => {
      let appName = sanitizeAppDisplayName(params.appName);
      let appPath = params.appPath;
      // Check if app exists
      const app = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });

      if (!app) {
        throw new charehError("App not found", charehErrorKind.NotFound);
      }

      // Security: reject NEW absolute paths - rename-app should only accept relative paths for new paths
      // Absolute paths should only be set through change-app-location handler
      // If the path is changing and it's absolute, reject it
      if (appPath !== app.path && path.isAbsolute(appPath)) {
        throw new Error(
          "Absolute paths are not allowed when renaming an app folder. Please use a relative folder name only. To change the storage location, use the 'Change location' button.",
        );
      }

      // Validate the folder name only when the path changes — a
      // display-name-only rename passes the existing path back unchanged, and
      // legacy folders that predate the naming policy must keep working.
      if (appPath !== app.path) {
        const validationError = validateAppFolderName(appPath);
        if (validationError) {
          throw new charehError(validationError, charehErrorKind.Validation);
        }
      }

      // If the current path is absolute, preserve the directory and only
      // change the folder name. Otherwise, resolve against the base path.
      const resolveCandidatePath = (folderName: string) =>
        path.isAbsolute(app.path)
          ? path.join(path.dirname(app.path), folderName)
          : getcharehAppPath(folderName);

      if (autoResolveConflicts) {
        // Blueprint approval: resolve the display-name suffix first, then
        // derive the folder from the final name so they track each other.
        const resolvedName = await resolveUniqueAppName(appName, {
          excludeAppId: appId,
        });
        if (resolvedName !== appName) {
          appName = resolvedName;
          appPath = slugifyAppFolderName(resolvedName);
        }
        appPath = await resolveUniqueFolderName(appPath, {
          excludeAppId: appId,
          resolveCandidate: resolveCandidatePath,
        });
      } else {
        // Check for conflicts with existing apps
        const nameConflict = await db.query.apps.findFirst({
          where: eq(apps.name, appName),
        });

        if (nameConflict && nameConflict.id !== appId) {
          throw new charehError(
            `An app with the name '${appName}' already exists`,
            charehErrorKind.Conflict,
          );
        }
      }

      const pathChanged = appPath !== app.path;
      const currentResolvedPath = getcharehAppPath(app.path);
      const newAppPath = resolveCandidatePath(appPath);

      let hasPathConflict = false;
      if (!autoResolveConflicts && pathChanged) {
        const allApps = await db.query.apps.findMany();
        // Compare case-insensitively: macOS and Windows filesystems are
        // case-insensitive by default, so `My-App` and `my-app` collide.
        hasPathConflict = allApps.some((existingApp) => {
          if (existingApp.id === appId) {
            return false;
          }
          return (
            getcharehAppPath(existingApp.path).toLowerCase() ===
            newAppPath.toLowerCase()
          );
        });
      }

      if (hasPathConflict) {
        throw new charehError(
          `An app with the path '${newAppPath}' already exists`,
          charehErrorKind.Conflict,
        );
      }

      // Stop the app if it's running
      if (runningApps.has(appId)) {
        const appInfo = runningApps.get(appId)!;
        try {
          await stopAppByInfo(appId, appInfo);
        } catch (error: any) {
          logger.error(`Error stopping app ${appId} before renaming:`, error);
          throw new Error(
            `Failed to stop app before renaming: ${error.message}`,
          );
        }
      }

      const oldAppPath = currentResolvedPath;
      // A case-only rename (e.g. `MyApp` -> `myapp`) targets the same
      // physical directory on case-insensitive filesystems (macOS/Windows
      // defaults), so copy-then-delete would destroy the app. fs.rename
      // handles case-only changes correctly on those filesystems.
      const isCaseOnlyRename =
        newAppPath !== oldAppPath &&
        newAppPath.toLowerCase() === oldAppPath.toLowerCase();
      // Only move files if needed
      if (isCaseOnlyRename) {
        try {
          await renameDirectoryWithCaseHop(oldAppPath, newAppPath);
        } catch (error: any) {
          logger.error(
            `Error renaming app directory from ${oldAppPath} to ${newAppPath}:`,
            error,
          );
          throw new charehError(
            `Failed to move app files: ${error.message}`,
            charehErrorKind.External,
          );
        }
      } else if (newAppPath !== oldAppPath) {
        // Move app files
        try {
          // Check if destination directory already exists
          if (fs.existsSync(newAppPath)) {
            throw new charehError(
              `Destination path '${newAppPath}' already exists`,
              charehErrorKind.Conflict,
            );
          }

          // Create parent directory if it doesn't exist
          await fsPromises.mkdir(path.dirname(newAppPath), {
            recursive: true,
          });

          // Copy the directory without node_modules
          await copyDir(oldAppPath, newAppPath, undefined, {
            excludeNodeModules: true,
          });
        } catch (error: any) {
          logger.error(
            `Error moving app files from ${oldAppPath} to ${newAppPath}:`,
            error,
          );
          if (ischarehError(error)) {
            throw error;
          }
          // Attempt cleanup if destination exists (partial copy may have occurred)
          if (fs.existsSync(newAppPath)) {
            try {
              await fsPromises.rm(newAppPath, {
                recursive: true,
                force: true,
              });
            } catch (cleanupError) {
              logger.warn(
                `Failed to clean up partial move at ${newAppPath}:`,
                cleanupError,
              );
            }
          }
          throw new charehError(
            `Failed to move app files: ${error.message}`,
            charehErrorKind.External,
          );
        }

        try {
          // Delete the old directory
          await fsPromises.rm(oldAppPath, { recursive: true, force: true });
        } catch (error: any) {
          // Why is this just a warning? This happens quite often on Windows
          // because it has an aggressive file lock.
          //
          // Not deleting the old directory is annoying, but not a big deal
          // since the user can do it themselves if they need to.
          logger.warn(`Error deleting old app directory ${oldAppPath}:`, error);
        }
      }

      // Update app in database
      // If the current path was absolute, store the new absolute path; otherwise store the relative path
      const pathToStore = path.isAbsolute(app.path) ? newAppPath : appPath;
      try {
        await db
          .update(apps)
          .set({
            name: appName,
            path: pathToStore,
          })
          .where(eq(apps.id, appId))
          .returning();

        return { name: appName, path: pathToStore };
      } catch (error: any) {
        // Attempt to rollback the file move
        if (isCaseOnlyRename) {
          try {
            await renameDirectoryWithCaseHop(newAppPath, oldAppPath);
          } catch (rollbackError) {
            logger.error(
              `Failed to rollback case-only rename during rename error:`,
              rollbackError,
            );
          }
        } else if (newAppPath !== oldAppPath) {
          try {
            // Copy back from new to old
            await copyDir(newAppPath, oldAppPath, undefined, {
              excludeNodeModules: true,
            });
            // Delete the new directory
            await fsPromises.rm(newAppPath, { recursive: true, force: true });
          } catch (rollbackError) {
            logger.error(
              `Failed to rollback file move during rename error:`,
              rollbackError,
            );
          }
        }

        logger.error(`Error updating app ${appId} in database:`, error);
        throw new charehError(
          `Failed to update app in database: ${error.message}`,
          charehErrorKind.External,
        );
      }
    },
  );
};

export const handlePreviewAppFolderName: AppContractHandler<
  typeof appContracts.previewAppFolderName
> = async (_, params) => {
  const displayName = sanitizeAppDisplayName(params.name);
  const app = params.appId
    ? await db.query.apps.findFirst({ where: eq(apps.id, params.appId) })
    : undefined;
  const resolveCandidate =
    app && path.isAbsolute(app.path)
      ? (folderName: string) => path.join(path.dirname(app.path), folderName)
      : undefined;
  const folderName = await resolveUniqueFolderName(
    slugifyAppFolderName(displayName),
    { excludeAppId: params.appId, resolveCandidate },
  );
  return { folderName };
};
