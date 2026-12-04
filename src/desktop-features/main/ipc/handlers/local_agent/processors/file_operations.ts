/** Git checkpoints for Local Agent turns. */
import log from "electron-log";
import {
  gitCommit,
  gitAddAll,
  getCurrentCommitHash,
  getGitUncommittedFiles,
} from "@/ipc/utils/git_utils";
import type { AgentContext } from "../tools/types";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
const logger = log.scope("file_operations");

export async function commitAllChanges(
  ctx: Pick<AgentContext, "appId" | "appPath" | "fileMutationCount">,
  chatSummary?: string,
): Promise<{
  commitHash?: string;
}> {
  return appOperationCoordinator.run(
    {
      appId: ctx.appId,
      operation: "commit current Local Agent app changes",
      resources: [readAppResource("app-path"), "repository"],
      refuseWhenRecording: "create a Local Agent checkpoint",
    },
    async () => {
      try {
        // Check for uncommitted changes
        const uncommittedFiles = await getGitUncommittedFiles({
          path: ctx.appPath,
        });
        const trimmedChatSummary = chatSummary?.trim();
        const message =
          trimmedChatSummary || `(${uncommittedFiles.length} files changed)`;
        let commitHash: string | undefined;

        if (uncommittedFiles.length > 0) {
          await gitAddAll({ path: ctx.appPath });
          try {
            commitHash = await gitCommit({
              path: ctx.appPath,
              message: message,
              // Low-level gitCommit is hook-free. Local Agent verification is
              // owned by run_pre_commit so a failing hook cannot prevent versioning.
            });
          } catch (error) {
            logger.error(
              `Failed to commit extra files: ${uncommittedFiles.join(", ")}`,
              error,
            );
          }
        } else if ((ctx.fileMutationCount ?? 0) > 0) {
          // Another concurrent finalizer may already have checkpointed this
          // turn's shared-tree edits. Preserve an immutable review/restore
          // target instead of treating the clean checkpoint as hashless.
          try {
            commitHash = await getCurrentCommitHash({ path: ctx.appPath });
          } catch (error) {
            logger.warn("Failed to resolve the clean checkpoint HEAD", error);
          }
        }

        return {
          commitHash,
        };
      } catch (error) {
        logger.error(`Failed to commit changes: ${error}`);
        throw new charehError(
          `Failed to commit changes: ${error}`,
          charehErrorKind.External,
        );
      }
    },
  );
}
