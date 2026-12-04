import { db } from "../../db";
import { chats, messages } from "../../db/schema";
import { and, eq } from "drizzle-orm";
import fs from "node:fs";
import { getcharehAppPath } from "../../paths/paths";
import path from "node:path";
import {
  assertNotProjectRootPath,
  lstatIfExists,
  prepareDeletePath,
  PreparedDeletePath,
  safeJoin,
} from "../utils/path_utils";

import log from "electron-log";
import {
  executeAddDependency,
  ExecuteAddDependencyError,
} from "./executeAddDependency";
import {
  gitCommit,
  gitAdd,
  gitRemove,
  gitAddAll,
  getGitUncommittedFiles,
  hasStagedChanges,
} from "../utils/git_utils";
import {
  getcharehWriteTags,
  getcharehRenameTags,
  getcharehDeleteTags,
  getcharehAddDependencyTags,
  getcharehExecuteSqlTags,
  getcharehSearchReplaceTags,
  getcharehCopyTags,
} from "../utils/chareh_tag_parser";
import { applySearchReplace } from "../../desktop-features/main/ipc/processors/search_replace_processor";
import { executeCopyFile } from "../utils/copy_file_utils";
import { escapeXmlAttr, escapeXmlContent } from "../../../shared/xmlEscape";
import { queueCloudSandboxSnapshotSync } from "../utils/cloud_sandbox_provider";
const readFile = fs.promises.readFile;
const logger = log.scope("response_processor");

interface Output {
  message: string;
  error: unknown;
}

function formatOutputError(error: unknown): string {
  if (error instanceof ExecuteAddDependencyError) {
    return error.displayDetails;
  }

  return error instanceof Error ? error.toString() : String(error);
}

function formatSkippedActionSummary(fullResponse: string): string {
  const counts: Array<[number, string, string]> = [
    [getcharehWriteTags(fullResponse).length, "write", "writes"],
    [getcharehRenameTags(fullResponse).length, "rename", "renames"],
    [getcharehDeleteTags(fullResponse).length, "delete", "deletes"],
    [
      getcharehAddDependencyTags(fullResponse).length,
      "dependency install",
      "dependency installs",
    ],
    [getcharehExecuteSqlTags(fullResponse).length, "SQL query", "SQL queries"],
    [
      getcharehSearchReplaceTags(fullResponse).length,
      "search-replace",
      "search-replaces",
    ],
    [getcharehCopyTags(fullResponse).length, "copy", "copies"],
  ];

  return counts
    .filter(([count]) => count > 0)
    .map(
      ([count, singular, plural]) =>
        `${count} ${count === 1 ? singular : plural}`,
    )
    .join(", ");
}

export async function dryRunSearchReplace({
  fullResponse,
  appPath,
}: {
  fullResponse: string;
  appPath: string;
}) {
  const issues: { filePath: string; error: string }[] = [];
  const charehSearchReplaceTags = getcharehSearchReplaceTags(fullResponse);
  for (const tag of charehSearchReplaceTags) {
    const filePath = tag.path;
    const fullFilePath = safeJoin(appPath, filePath);
    try {
      if (!fs.existsSync(fullFilePath)) {
        issues.push({
          filePath,
          error: `Search-replace target file does not exist: ${filePath}`,
        });
        continue;
      }

      const original = await readFile(fullFilePath, "utf8");
      const result = applySearchReplace(original, tag.content);
      if (!result.success || typeof result.content !== "string") {
        issues.push({
          filePath,
          error:
            "Unable to apply search-replace to file because: " + result.error,
        });
        logger.warn(
          `Unable to apply search-replace to file ${filePath} because: ${result.error}. Original content:\n${original}\n Diff content:\n${tag.content}`,
        );
        continue;
      }
    } catch (error) {
      issues.push({
        filePath,
        error: error?.toString() ?? "Unknown error",
      });
    }
  }
  return issues;
}

export async function processFullResponseActions(
  fullResponse: string,
  chatId: number,
  {
    chatSummary,
    messageId,
  }: {
    chatSummary: string | undefined;
    messageId: number;
  },
): Promise<{
  updatedFiles?: boolean;
  error?: string;
  extraFiles?: string[];
  extraFilesError?: string;
  warningMessages?: string[];
}> {
  logger.log("processFullResponseActions for chatId", chatId);
  // Get the app associated with the chat
  const chatWithApp = await db.query.chats.findFirst({
    where: eq(chats.id, chatId),
    with: {
      app: true,
    },
  });
  if (!chatWithApp || !chatWithApp.app) {
    logger.error(`No app found for chat ID: ${chatId}`);
    return {};
  }

  const appPath = getcharehAppPath(chatWithApp.app.path);
  const charehDeletePaths = getcharehDeleteTags(fullResponse);
  let preparedDeletePaths: PreparedDeletePath[];
  try {
    // Perform the lexical pass across the entire batch first so a later root
    // alias cannot cause even read-only filesystem work for an earlier path.
    for (const filePath of charehDeletePaths) {
      assertNotProjectRootPath(appPath, filePath);
    }
    preparedDeletePaths = await Promise.all(
      charehDeletePaths.map((filePath) => prepareDeletePath(appPath, filePath)),
    );
  } catch (error) {
    logger.error("Refusing unsafe delete response:", error);
    const message = error instanceof Error ? error.message : String(error);
    const skippedActions = formatSkippedActionSummary(fullResponse);
    return {
      error: `${message} No actions from this response were applied. Skipped: ${skippedActions}.`,
    };
  }
  const writtenFiles: string[] = [];
  const renamedFiles: string[] = [];
  const deletedFiles: string[] = [];
  const processedDeletePaths: string[] = [];
  let hasChanges = false;

  const warnings: Output[] = [];
  const errors: Output[] = [];
  const warningMessages: string[] = [];

  try {
    // Extract all tags
    const charehWriteTags = getcharehWriteTags(fullResponse);
    const charehRenameTags = getcharehRenameTags(fullResponse);
    const charehAddDependencyPackages =
      getcharehAddDependencyTags(fullResponse);
    let installedOrUpdatedDependencyPackages: string[] = [];
    const charehExecuteSqlQueries = getcharehExecuteSqlTags(fullResponse);

    const message = await db.query.messages.findFirst({
      where: and(
        eq(messages.id, messageId),
        eq(messages.role, "assistant"),
        eq(messages.chatId, chatId),
      ),
    });

    if (!message) {
      logger.error(`No message found for ID: ${messageId}`);
      return {};
    }

    // Retired XML SQL must not bypass the current execute_sql consent path.
    for (const _query of charehExecuteSqlQueries) {
      errors.push({
        message:
          "SQL execution through legacy response tags is no longer supported.",
        error:
          "Use the execute_sql tool with the configured project database and normal consent controls.",
      });
    }

    // TODO: Handle add dependency tags
    if (charehAddDependencyPackages.length > 0) {
      try {
        const addDependencyResult = await executeAddDependency({
          packages: charehAddDependencyPackages,
          message: message,
          appPath,
        });
        warningMessages.push(...addDependencyResult.warningMessages);
        installedOrUpdatedDependencyPackages = charehAddDependencyPackages;
      } catch (error) {
        if (error instanceof ExecuteAddDependencyError) {
          warningMessages.push(...error.warningMessages);
          installedOrUpdatedDependencyPackages = error.completedPackages;
          errors.push({
            message:
              error.completedPackages.length > 0
                ? `Partially installed or updated dependencies: ${error.completedPackages.join(", ")}. ${error.displaySummary}`
                : `Failed to add dependencies: ${charehAddDependencyPackages.join(", ")}. ${error.displaySummary}`,
            error: error.displayDetails,
          });
        } else {
          errors.push({
            message: `Failed to add dependencies: ${charehAddDependencyPackages.join(", ")}`,
            error: error,
          });
        }
      }
      if (installedOrUpdatedDependencyPackages.length > 0) {
        writtenFiles.push("package.json");
        const pnpmFilename = "pnpm-lock.yaml";
        if (fs.existsSync(safeJoin(appPath, pnpmFilename))) {
          writtenFiles.push(pnpmFilename);
        }
        const packageLockFilename = "package-lock.json";
        if (fs.existsSync(safeJoin(appPath, packageLockFilename))) {
          writtenFiles.push(packageLockFilename);
        }
      }
    }

    //////////////////////
    // File operations //
    // Do it in this order:
    // 1. Deletes
    // 2. Renames
    // 3. Writes
    //
    // Why?
    // - Deleting first avoids path conflicts before the other operations.
    // - LLMs like to rename and then edit the same file.
    //////////////////////

    // Process all file deletions
    for (const preparedDeletePath of preparedDeletePaths) {
      // Revalidate as a best-effort check after the batch preflight. A narrow
      // TOCTOU window remains before the userspace unlink/rmdir call.
      const { relativePath: filePath, fullPath: fullFilePath } =
        await prepareDeletePath(appPath, preparedDeletePath.relativePath);
      processedDeletePaths.push(filePath);

      // Delete the file if it exists
      const targetStat = lstatIfExists(fullFilePath);
      if (targetStat) {
        if (targetStat.isDirectory()) {
          fs.rmdirSync(fullFilePath, { recursive: true });
        } else {
          fs.unlinkSync(fullFilePath);
        }
        logger.log(`Successfully deleted file: ${fullFilePath}`);
        deletedFiles.push(filePath);

        // Remove the file from git
        try {
          await gitRemove({ path: appPath, filepath: filePath });
        } catch (error) {
          logger.warn(`Failed to git remove deleted file ${filePath}:`, error);
          // Continue even if remove fails as the file was still deleted
        }
      } else {
        logger.warn(`File to delete does not exist: ${fullFilePath}`);
      }
    }

    // Process all file renames
    for (const tag of charehRenameTags) {
      const fromPath = safeJoin(appPath, tag.from);
      const toPath = safeJoin(appPath, tag.to);

      // Ensure target directory exists
      const dirPath = path.dirname(toPath);
      fs.mkdirSync(dirPath, { recursive: true });

      // Rename the file
      if (fs.existsSync(fromPath)) {
        fs.renameSync(fromPath, toPath);
        logger.log(`Successfully renamed file: ${fromPath} -> ${toPath}`);
        renamedFiles.push(tag.to);

        // Add the new file and remove the old one from git
        await gitAdd({ path: appPath, filepath: tag.to });
        try {
          await gitRemove({ path: appPath, filepath: tag.from });
        } catch (error) {
          logger.warn(`Failed to git remove old file ${tag.from}:`, error);
          // Continue even if remove fails as the file was still renamed
        }
      } else {
        logger.warn(`Source file for rename does not exist: ${fromPath}`);
      }
    }

    // Process all search-replace edits
    const charehSearchReplaceTags = getcharehSearchReplaceTags(fullResponse);
    for (const tag of charehSearchReplaceTags) {
      const filePath = tag.path;
      const fullFilePath = safeJoin(appPath, filePath);

      try {
        if (!fs.existsSync(fullFilePath)) {
          // Do not show warning to user because we already attempt to do a <chareh-write> tag to fix it.
          logger.warn(`Search-replace target file does not exist: ${filePath}`);
          continue;
        }
        const original = await readFile(fullFilePath, "utf8");
        const result = applySearchReplace(original, tag.content);
        if (!result.success || typeof result.content !== "string") {
          // Do not show warning to user because we already attempt to do a <chareh-write> and/or a subsequent <chareh-search-replace> tag to fix it.
          logger.warn(
            `Failed to apply search-replace to ${filePath}: ${result.error ?? "unknown"}`,
          );
          continue;
        }
        // Write modified content
        fs.writeFileSync(fullFilePath, result.content);
        writtenFiles.push(filePath);
      } catch (error) {
        errors.push({
          message: `Error applying search-replace to ${filePath}`,
          error: error,
        });
      }
    }

    // Process all file copies
    const charehCopyTags = getcharehCopyTags(fullResponse);
    for (const tag of charehCopyTags) {
      try {
        await executeCopyFile({
          from: tag.from,
          to: tag.to,
          appId: chatWithApp.app.id,
        });

        writtenFiles.push(tag.to);
      } catch (error) {
        errors.push({
          message: `Failed to copy ${tag.from} to ${tag.to}`,
          error: error,
        });
      }
    }

    // Process all file writes
    for (const tag of charehWriteTags) {
      const filePath = tag.path;
      const content = tag.content;
      const fullFilePath = safeJoin(appPath, filePath);

      // Ensure directory exists
      const dirPath = path.dirname(fullFilePath);
      fs.mkdirSync(dirPath, { recursive: true });

      // Write file content
      fs.writeFileSync(fullFilePath, content);
      logger.log(`Successfully wrote file: ${fullFilePath}`);
      writtenFiles.push(filePath);
    }

    // If we have any file changes, commit them all at once
    hasChanges =
      writtenFiles.length > 0 ||
      renamedFiles.length > 0 ||
      deletedFiles.length > 0 ||
      charehAddDependencyPackages.length > 0;

    let uncommittedFiles: string[] = [];
    let extraFilesError: string | undefined;

    if (hasChanges) {
      // Stage all written files
      for (const file of writtenFiles) {
        await gitAdd({ path: appPath, filepath: file });
      }
      if (fs.existsSync(safeJoin(appPath, "pnpm-workspace.yaml"))) {
        await gitAdd({ path: appPath, filepath: "pnpm-workspace.yaml" });
      }

      // Create commit with details of all changes
      const changes = [];
      if (writtenFiles.length > 0)
        changes.push(`wrote ${writtenFiles.length} file(s)`);
      if (renamedFiles.length > 0)
        changes.push(`renamed ${renamedFiles.length} file(s)`);
      if (deletedFiles.length > 0)
        changes.push(`deleted ${deletedFiles.length} file(s)`);
      if (installedOrUpdatedDependencyPackages.length > 0)
        changes.push(
          `installed or updated ${installedOrUpdatedDependencyPackages.join(", ")} package(s)`,
        );
      if (charehExecuteSqlQueries.length > 0)
        changes.push(`executed ${charehExecuteSqlQueries.length} SQL queries`);

      const changeSummary = changes.join(", ");
      const trimmedChatSummary = chatSummary?.trim();
      const message = trimmedChatSummary
        ? changeSummary
          ? `${trimmedChatSummary} - ${changeSummary}`
          : trimmedChatSummary
        : changeSummary || "updated project files";

      // Verify there are actual staged changes before committing.
      // Files may be "written" with identical content (e.g. regenerated by the AI),
      // resulting in no actual git diff and causing "nothing to commit" errors.
      // We check staged changes specifically (not the entire working tree) to avoid
      // false positives from unrelated unstaged/untracked files.
      const staged = await hasStagedChanges({ path: appPath });
      if (!staged) {
        logger.log(
          "No actual git changes detected after staging (files may have been rewritten with identical content), skipping commit",
        );
        hasChanges = false;
      } else {
        // Use chat summary, if provided, or default for commit message
        let commitHash = await gitCommit({
          path: appPath,
          message,
        });
        logger.log(`Successfully committed changes: ${changes.join(", ")}`);

        // Check for any uncommitted changes after the commit
        uncommittedFiles = await getGitUncommittedFiles({ path: appPath });

        if (uncommittedFiles.length > 0) {
          // Stage all changes
          await gitAddAll({ path: appPath });
          try {
            commitHash = await gitCommit({
              path: appPath,
              message: message + " + extra files edited outside of چاره",
              amend: true,
            });
            logger.log(
              `Amend commit with changes outside of چاره: ${uncommittedFiles.join(", ")}`,
            );
          } catch (error) {
            // Just log, but don't throw an error because the user can still
            // commit these changes outside of چاره if needed.
            logger.error(
              `Failed to commit changes outside of چاره: ${uncommittedFiles.join(", ")}`,
            );
            extraFilesError = (error as any).toString();
          }
        }

        // Save the commit hash to the message
        await db
          .update(messages)
          .set({
            commitHash: commitHash,
          })
          .where(eq(messages.id, messageId));
      }
    }
    logger.log("mark as approved: hasChanges", hasChanges);
    // Update the message to approved
    await db
      .update(messages)
      .set({
        approvalState: "approved",
      })
      .where(eq(messages.id, messageId));

    if (hasChanges) {
      queueCloudSandboxSnapshotSync({
        appId: chatWithApp.app.id,
        changedPaths: [...writtenFiles, ...renamedFiles],
        deletedPaths: [
          ...processedDeletePaths,
          ...charehRenameTags.map((renameTag) => renameTag.from),
        ],
      });
    }

    return {
      updatedFiles: hasChanges,
      extraFiles: uncommittedFiles.length > 0 ? uncommittedFiles : undefined,
      extraFilesError,
      warningMessages:
        warningMessages.length > 0 ? [...new Set(warningMessages)] : undefined,
    };
  } catch (error: unknown) {
    logger.error("Error processing files:", error);
    return {
      error: (error as any).toString(),
      warningMessages:
        warningMessages.length > 0 ? [...new Set(warningMessages)] : undefined,
    };
  } finally {
    const appendedContent = `
    ${warnings
      .map(
        (warning) =>
          `<chareh-output type="warning" message="${escapeXmlAttr(warning.message)}">${escapeXmlContent(formatOutputError(warning.error))}</chareh-output>`,
      )
      .join("\n")}
    ${errors
      .map(
        (error) =>
          `<chareh-output type="error" message="${escapeXmlAttr(error.message)}">${escapeXmlContent(formatOutputError(error.error))}</chareh-output>`,
      )
      .join("\n")}
    `;
    if (appendedContent.length > 0) {
      await db
        .update(messages)
        .set({
          content: fullResponse + "\n\n" + appendedContent,
        })
        .where(eq(messages.id, messageId));
    }
  }
}
