import { dialog } from "electron";
import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import fs from "node:fs";
import path from "node:path";
import { getcharehAppPath } from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import { runningApps, stopAppByInfo } from "@/ipc/utils/process_manager";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { LegacyAppHandler, AppContractHandler } from "./handler_types";
import { logger } from "./logging";
import { copyDir } from "./copy_directory";

export const handleSelectAppLocation: LegacyAppHandler = async (
  _,
  { defaultPath }: { defaultPath?: string },
): Promise<{ path: string | null; canceled: boolean }> => {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory", "createDirectory"],
    title: "Select a folder where this app will be stored",
    defaultPath,
  });

  if (result.canceled || !result.filePaths[0]) {
    return { path: null, canceled: true };
  }

  return { path: result.filePaths[0], canceled: false };
};

export const handleChangeAppLocation: AppContractHandler<
  typeof appContracts.changeAppLocation
> = async (_, params) => {
  const { appId, parentDirectory } = params;

  if (!parentDirectory) {
    throw new charehError(
      "No destination folder provided.",
      charehErrorKind.External,
    );
  }

  if (!path.isAbsolute(parentDirectory)) {
    throw new charehError(
      "Please select an absolute destination folder.",
      charehErrorKind.External,
    );
  }

  const normalizedParentDir = path.normalize(parentDirectory);

  return appOperationCoordinator.run(
    {
      appId,
      operation: "change-app-location",
      resources: ["app-path", "repository", "runtime"],
      // Moves the directory out from under the running dev server the
      // recording is capturing.
      refuseWhenRecording: "move this app",
    },
    async () => {
      const app = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });

      if (!app) {
        throw new charehError("App not found", charehErrorKind.NotFound);
      }

      const currentResolvedPath = getcharehAppPath(app.path);
      // Extract app folder name from current path (works for both absolute and relative paths)
      const appFolderName = path.basename(
        path.isAbsolute(app.path) ? app.path : currentResolvedPath,
      );
      const nextResolvedPath = path.join(normalizedParentDir, appFolderName);

      if (currentResolvedPath === nextResolvedPath) {
        // Path hasn't changed, but we should update to absolute path format if needed
        if (!path.isAbsolute(app.path)) {
          await db
            .update(apps)
            .set({ path: nextResolvedPath })
            .where(eq(apps.id, appId));
        }
        return {
          resolvedPath: nextResolvedPath,
        };
      }

      const allApps = await db.query.apps.findMany();
      const conflict = allApps.some(
        (existingApp) =>
          existingApp.id !== appId &&
          getcharehAppPath(existingApp.path) === nextResolvedPath,
      );

      if (conflict) {
        throw new Error(
          `Another app already exists at '${nextResolvedPath}'. Please choose a different folder.`,
        );
      }

      if (fs.existsSync(nextResolvedPath)) {
        throw new Error(
          `Destination path '${nextResolvedPath}' already exists. Please choose an empty folder.`,
        );
      }

      // Check if source path exists - if not, just update the DB path without copying
      const sourceExists = fs.existsSync(currentResolvedPath);
      if (!sourceExists) {
        logger.warn(
          `Source path ${currentResolvedPath} does not exist. Updating database path only.`,
        );
        await db
          .update(apps)
          .set({ path: nextResolvedPath })
          .where(eq(apps.id, appId));
        return {
          resolvedPath: nextResolvedPath,
        };
      }

      if (runningApps.has(appId)) {
        const appInfo = runningApps.get(appId)!;
        try {
          await stopAppByInfo(appId, appInfo);
        } catch (error: any) {
          logger.error(`Error stopping app ${appId} before moving:`, error);
          throw new charehError(
            `Failed to stop app before moving: ${error.message}`,
            charehErrorKind.External,
          );
        }
      }

      await fsPromises.mkdir(normalizedParentDir, { recursive: true });

      try {
        // Copy the directory without node_modules
        await copyDir(currentResolvedPath, nextResolvedPath, undefined, {
          excludeNodeModules: true,
        });

        // Update path to absolute path
        await db
          .update(apps)
          .set({ path: nextResolvedPath })
          .where(eq(apps.id, appId));

        try {
          await fsPromises.rm(currentResolvedPath, {
            recursive: true,
            force: true,
          });
        } catch (error: any) {
          logger.warn(
            `Error deleting old app directory ${currentResolvedPath}:`,
            error,
          );
        }

        return {
          resolvedPath: nextResolvedPath,
        };
      } catch (error: any) {
        // Attempt cleanup if destination exists (partial copy may have occurred)
        if (fs.existsSync(nextResolvedPath)) {
          try {
            await fsPromises.rm(nextResolvedPath, {
              recursive: true,
              force: true,
            });
          } catch (cleanupError) {
            logger.warn(
              `Failed to clean up partial move at ${nextResolvedPath}:`,
              cleanupError,
            );
          }
        }
        logger.error(
          `Error moving app files from ${currentResolvedPath} to ${nextResolvedPath}:`,
          error,
        );
        throw new charehError(
          `Failed to move app files: ${error.message}`,
          charehErrorKind.External,
        );
      }
    },
  );
};
