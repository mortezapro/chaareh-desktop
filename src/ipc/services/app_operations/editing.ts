import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import { LocalFileHistory } from "@/ipc/services/local_file_history";
import fs from "node:fs";
import path from "node:path";
import { getcharehAppPath } from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import { queueCloudSandboxSnapshotSync } from "@/ipc/utils/cloud_sandbox_provider";
import { gitService } from "@/ipc/services/git_service";
import { normalizePath } from "../../../../shared/normalizePath";
import { safeJoin } from "@/ipc/utils/path_utils";
import { storeDbTimestampAtCurrentVersion } from "@/ipc/utils/neon_timestamp_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

export const createListFileHistoryHandler =
  (
    fileHistory: LocalFileHistory,
  ): AppContractHandler<typeof appContracts.listFileHistory> =>
  async (_, { appId, filePath }) => {
    const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
    if (!app) throw new charehError("App not found", charehErrorKind.NotFound);
    safeJoin(getcharehAppPath(app.path), normalizePath(filePath));
    return fileHistory.list(appId, normalizePath(filePath));
  };

export const createReadFileHistoryHandler =
  (
    fileHistory: LocalFileHistory,
  ): AppContractHandler<typeof appContracts.readFileHistory> =>
  async (_, { appId, filePath, versionId }) => {
    const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
    if (!app) throw new charehError("App not found", charehErrorKind.NotFound);
    safeJoin(getcharehAppPath(app.path), normalizePath(filePath));
    return fileHistory.read(appId, normalizePath(filePath), versionId);
  };

export const createEditAppFileHandler =
  (
    fileHistory: LocalFileHistory,
  ): AppContractHandler<typeof appContracts.editAppFile> =>
  async (_, params) =>
    appOperationCoordinator.run(
      {
        appId: params.appId,
        operation: "edit-app-file",
        resources: [readAppResource("app-path"), "repository"],
        refuseWhenRecording: "edit files",
      },
      async () => {
        let { appId, filePath, content } = params;
        // It should already be normalized, but just in case.
        filePath = normalizePath(filePath);
        const app = await db.query.apps.findFirst({
          where: eq(apps.id, appId),
        });

        if (!app) {
          throw new charehError("App not found", charehErrorKind.NotFound);
        }

        const appPath = getcharehAppPath(app.path);
        const fullPath = safeJoin(appPath, filePath);

        if (app.neonProjectId && app.neonDevelopmentBranchId) {
          try {
            await storeDbTimestampAtCurrentVersion({
              appId: app.id,
            });
          } catch (error) {
            logger.error(
              "Error storing Neon timestamp at current version:",
              error,
            );
            throw new Error(
              "Could not store Neon timestamp at current version; database versioning functionality is not working: " +
                error,
            );
          }
        }

        // Ensure directory exists
        const dirPath = path.dirname(fullPath);
        await fsPromises.mkdir(dirPath, { recursive: true });

        // Resolve links before reading or replacing a file for history.
        const realRoot = await fsPromises.realpath(appPath);
        const realParent = await fsPromises.realpath(dirPath);
        const assertContained = (candidate: string) => {
          const relative = path.relative(realRoot, candidate);
          if (
            relative === ".." ||
            relative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relative)
          ) {
            throw new charehError(
              "Cannot edit files outside the app",
              charehErrorKind.Precondition,
            );
          }
        };
        assertContained(realParent);
        try {
          assertContained(await fsPromises.realpath(fullPath));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }

        try {
          try {
            if ((await fsPromises.stat(fullPath)).size <= 1024 * 1024) {
              const previous = await fsPromises.readFile(fullPath, "utf8");
              await fileHistory.record(appId, filePath, previous);
            }
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
          await fsPromises.writeFile(fullPath, content, "utf-8");
          await fileHistory.record(appId, filePath, content);

          // Check if git repository exists and stage the change. Saves are staged
          // (not committed) so edits spanning multiple files can be reviewed and
          // committed together from the code editor's Commit menu.
          if (fs.existsSync(path.join(appPath, ".git"))) {
            await gitService.stageFile({
              path: appPath,
              filepath: filePath,
            });
          }
        } catch (error: any) {
          logger.error(
            `Error writing file ${filePath} for app ${appId}:`,
            error,
          );
          throw new charehError(
            `Failed to write file: ${error.message}`,
            charehErrorKind.External,
          );
        }

        queueCloudSandboxSnapshotSync({
          appId,
          changedPaths: [filePath],
        });

        return {};
      },
    );
