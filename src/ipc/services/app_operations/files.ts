import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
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
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";
import { readAppFileForEditor } from "@/ipc/utils/bounded_text_file";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

export const handleReadAppFile: AppContractHandler<
  typeof appContracts.readAppFile
> = async (_, params) => {
  const { appId, filePath } = params;
  const app = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });

  if (!app) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  const appPath = getcharehAppPath(app.path);
  const fullPath = safeJoin(appPath, filePath);

  try {
    return await readAppFileForEditor({
      rootPath: appPath,
      filePath: fullPath,
      displayPath: filePath,
    });
  } catch (error) {
    if (ischarehError(error)) throw error;
    logger.error(`Error reading file ${filePath} for app ${appId}:`, error);
    throw new charehError("Failed to read file", charehErrorKind.External, {
      cause: error,
    });
  }
};

export const handleMutateAppPath: AppContractHandler<
  typeof appContracts.mutateAppPath
> = async (_, params) => {
  return appOperationCoordinator.run(
    {
      appId: params.appId,
      operation: `editor-${params.action}`,
      resources: [readAppResource("app-path"), "repository-worktree"],
      refuseWhenRecording: "change project files from the editor",
    },
    async () => {
      const appRow = await db.query.apps.findFirst({
        where: eq(apps.id, params.appId),
      });
      if (!appRow)
        throw new charehError("App not found", charehErrorKind.NotFound);
      const appPath = getcharehAppPath(appRow.path);
      const source = safeJoin(appPath, normalizePath(params.path));
      const destinationRelative =
        "destination" in params ? normalizePath(params.destination) : null;
      const destination = destinationRelative
        ? safeJoin(appPath, destinationRelative)
        : null;
      if (params.action === "create-file") {
        await fsPromises.mkdir(path.dirname(source), { recursive: true });
        await fsPromises.writeFile(source, "", {
          encoding: "utf8",
          flag: "wx",
        });
      } else if (params.action === "create-folder") {
        await fsPromises.mkdir(source, { recursive: false });
      } else if (params.action === "rename") {
        if (!destination)
          throw new charehError(
            "Destination is required",
            charehErrorKind.Validation,
          );
        await fsPromises.mkdir(path.dirname(destination), {
          recursive: true,
        });
        await fsPromises.rename(source, destination);
      } else if (params.action === "duplicate") {
        if (!destination)
          throw new charehError(
            "Destination is required",
            charehErrorKind.Validation,
          );
        await fsPromises.cp(source, destination, {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      } else {
        await fsPromises.rm(source, { recursive: true, force: false });
      }
      if (
        params.action !== "create-folder" &&
        fs.existsSync(path.join(appPath, ".git"))
      ) {
        await gitService.stageFile({
          path: appPath,
          filepath: normalizePath(params.path),
        });
        if (destination)
          await gitService.stageFile({
            path: appPath,
            filepath: destinationRelative!,
          });
      }
      queueCloudSandboxSnapshotSync({
        appId: params.appId,
        changedPaths: [
          params.path,
          ...(destinationRelative ? [destinationRelative] : []),
        ],
      });
      return {
        path:
          params.action === "delete"
            ? null
            : (destinationRelative ?? normalizePath(params.path)),
      };
    },
  );
};
