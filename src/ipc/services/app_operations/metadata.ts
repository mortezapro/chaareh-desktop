import { listDatabaseConnections } from "@/project_database/service";
import { db } from "@/db";
import { apps } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import { getcharehAppPath } from "@/paths/paths";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import { getFilesRecursively } from "@/ipc/utils/file_utils";
import { normalizePath } from "../../../../shared/normalizePath";
import { getVercelTeamSlug } from "@/ipc/utils/vercel_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { detectFrameworkType } from "@/ipc/utils/framework_utils";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

export const handleGetApp: AppContractHandler<
  typeof appContracts.getApp
> = async (_, appId) => {
  const app = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });

  if (!app) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  // Get app files
  const appPath = getcharehAppPath(app.path);
  let files: string[] = [];

  try {
    files = getFilesRecursively(appPath, appPath);
    // Normalize the path to use forward slashes so file tree (UI)
    // can parse it more consistently across platforms.
    files = files.map((path) => normalizePath(path));
  } catch (error) {
    logger.error(`Error reading files for app ${appId}:`, error);
    // Return app even if files couldn't be read
  }

  let vercelTeamSlug: string | null = null;
  if (app.vercelTeamId) {
    vercelTeamSlug = await getVercelTeamSlug(app.vercelTeamId);
  }

  return {
    ...app,
    databaseProvider:
      (await listDatabaseConnections(appId)).connections.find(
        (row) => row.environment === "development",
      )?.config.provider ?? null,
    needsDatabaseReconnect: app.databaseNeedsReconnect,
    files,
    frameworkType: detectFrameworkType(appPath),
    resolvedPath: appPath,
    vercelTeamSlug,
  };
};

export const handleListApps: AppContractHandler<
  typeof appContracts.listApps
> = async () => {
  const allApps = await db.query.apps.findMany({
    orderBy: [desc(apps.createdAt)],
  });
  const appsWithResolvedPath = allApps.map((app) => ({
    ...app,
    resolvedPath: getcharehAppPath(app.path),
  }));
  return {
    apps: appsWithResolvedPath,
  };
};

export const handleAddToFavorite: AppContractHandler<
  typeof appContracts.addToFavorite
> = async (_, params) => {
  const { appId } = params;
  return appOperationCoordinator.run(
    {
      appId,
      operation: "toggle-favorite",
      resources: ["metadata"],
    },
    async () => {
      try {
        // Fetch the current isFavorite value
        const result = await db
          .select({ isFavorite: apps.isFavorite })
          .from(apps)
          .where(eq(apps.id, appId))
          .limit(1);

        if (result.length === 0) {
          throw new charehError(
            `App with ID ${appId} not found.`,
            charehErrorKind.NotFound,
          );
        }

        const currentIsFavorite = result[0].isFavorite;

        // Toggle the isFavorite value
        const updated = await db
          .update(apps)
          .set({ isFavorite: !currentIsFavorite })
          .where(eq(apps.id, appId))
          .returning({ isFavorite: apps.isFavorite });

        if (updated.length === 0) {
          throw new Error(
            `Failed to update favorite status for app ID ${appId}.`,
          );
        }

        // Return the updated isFavorite value
        return { isFavorite: updated[0].isFavorite };
      } catch (error: any) {
        logger.error(
          `Error in add-to-favorite handler for app ID ${appId}:`,
          error,
        );
        throw new charehError(
          `Failed to toggle favorite status: ${error.message}`,
          charehErrorKind.External,
        );
      }
    },
  );
};

export const handleSetTestingEnabled: AppContractHandler<
  typeof appContracts.setTestingEnabled
> = async (_, params) => {
  const { appId, enabled } = params;
  return appOperationCoordinator.run(
    {
      appId,
      operation: "set-testing-enabled",
      resources: ["metadata"],
    },
    async () => {
      const updated = await db
        .update(apps)
        .set({ testingEnabled: enabled })
        .where(eq(apps.id, appId))
        .returning({ testingEnabled: apps.testingEnabled });

      if (updated.length === 0) {
        throw new charehError(
          `App with ID ${appId} not found.`,
          charehErrorKind.NotFound,
        );
      }

      return { testingEnabled: updated[0].testingEnabled };
    },
  );
};

export const handleUpdateAppCommands: AppContractHandler<
  typeof appContracts.updateAppCommands
> = async (_, params) => {
  const { appId, installCommand, startCommand } = params;

  const app = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });

  if (!app) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  const trimmedInstall = installCommand?.trim() || null;
  const trimmedStart = startCommand?.trim() || null;

  // Both commands must be provided together, or both must be null
  if ((trimmedInstall === null) !== (trimmedStart === null)) {
    throw new Error(
      "Both install and start commands are required when customizing",
    );
  }

  await db
    .update(apps)
    .set({
      installCommand: trimmedInstall,
      startCommand: trimmedStart,
    })
    .where(eq(apps.id, appId));

  logger.info(`Updated commands for app ${appId}`);
};
