import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import { getcharehAppPath } from "@/paths/paths";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import {
  gitListBranches,
  gitRenameBranch,
  getCurrentCommitHash,
} from "@/ipc/utils/git_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

export const handleRenameBranch: AppContractHandler<
  typeof appContracts.renameBranch
> = async (_, params) => {
  const { appId, oldBranchName, newBranchName } = params;
  return appOperationCoordinator.run(
    {
      appId,
      operation: "rename-branch",
      resources: [readAppResource("app-path"), "repository"],
      refuseWhenRecording: "rename this branch",
    },
    async () => {
      const app = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });
      if (!app) {
        throw new charehError("App not found", charehErrorKind.NotFound);
      }
      const appPath = getcharehAppPath(app.path);

      try {
        // Check if the old branch exists
        const branches = await gitListBranches({ path: appPath });
        if (!branches.includes(oldBranchName)) {
          throw new charehError(
            `Branch '${oldBranchName}' not found.`,
            charehErrorKind.NotFound,
          );
        }

        // Check if the new branch name already exists
        if (branches.includes(newBranchName)) {
          // If newBranchName is 'main' and oldBranchName is 'master',
          // and 'main' already exists, we might want to allow this if 'main' is the current branch
          // and just switch to it, or delete 'master'.
          // For now, let's keep it simple and throw an error.
          throw new Error(
            `Branch '${newBranchName}' already exists. Cannot rename.`,
          );
        }

        await gitRenameBranch({
          path: appPath,
          oldBranch: oldBranchName,
          newBranch: newBranchName,
        });
        logger.info(
          `Branch renamed from '${oldBranchName}' to '${newBranchName}' for app ${appId}`,
        );
      } catch (error: any) {
        logger.error(
          `Failed to rename branch for app ${appId}: ${error.message}`,
        );
        throw new Error(
          `Failed to rename branch '${oldBranchName}' to '${newBranchName}': ${error.message}`,
        );
      }
    },
  );
};

export const handleGetCurrentCommitHash: AppContractHandler<
  typeof appContracts.getCurrentCommitHash
> = async (_, params) => {
  const { appId } = params;

  const appRecord = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });
  if (!appRecord) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  const appPath = getcharehAppPath(appRecord.path);
  try {
    const commitHash = await getCurrentCommitHash({ path: appPath });
    return { commitHash };
  } catch {
    return { commitHash: null };
  }
};
