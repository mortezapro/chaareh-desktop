import log from "electron-log";
import { z } from "zod";
import {
  ensureGitLineEndingPolicy,
  getGitStateFingerprint,
  getGitProcessEnvironment,
} from "@/ipc/utils/git_utils";
import {
  runBufferedProcess,
  type BufferedProcessResult,
} from "@/ipc/utils/buffered_process";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import {
  formatPreCommitOutput,
  isPreCommitHookAvailable,
  PRE_COMMIT_STAGING_TIMEOUT_MS,
  PRE_COMMIT_TIMEOUT_MS,
  runPreCommitHook,
} from "@/ipc/services/pre_commit_service";
import { queueCloudSandboxSnapshotSync } from "@/ipc/utils/cloud_sandbox_provider";
import { getPackageManagerCommandEnv } from "@/ipc/utils/socket_firewall";
import {
  AgentContext,
  ToolDefinition,
  escapeXmlAttr,
  escapeXmlContent,
} from "./types";
import { trackWorkspaceMutation } from "./tool_invocation";

export { isPreCommitHookAvailable } from "@/ipc/services/pre_commit_service";

export const MAX_PRE_COMMIT_RUNS_PER_TURN = 3;
const logger = log.scope("run_pre_commit");

const runPreCommitSchema = z.object({});

async function tryGetGitStateFingerprint(
  appPath: string,
  phase: "before" | "after",
  signal?: AbortSignal,
): Promise<string | undefined> {
  try {
    return await getGitStateFingerprint(appPath, signal);
  } catch (error) {
    logger.warn(`Failed to fingerprint Git state ${phase} pre-commit:`, error);
    return undefined;
  }
}

function appendNote(body: string, note?: string): string {
  return note ? `${body}\n\n${note}` : body;
}

function complete(
  ctx: AgentContext,
  title: string,
  body: string,
  state: "finished" | "warning" = "finished",
): string {
  ctx.onXmlComplete(
    `<chareh-status title="${escapeXmlAttr(title)}" state="${state}">\n${escapeXmlContent(body)}\n</chareh-status>`,
  );
  return body;
}

export const runPreCommitTool: ToolDefinition<
  z.infer<typeof runPreCommitSchema>
> = {
  name: "run_pre_commit",
  description: `Stage all current workspace changes and run the repository's configured pre-commit hook.

- Call this after finishing file edits, before ending the turn.
- If it fails, use the returned output to fix the files, then call it again.
- A retry is allowed only after files changed. Hook-generated changes count.
- Stop after ${MAX_PRE_COMMIT_RUNS_PER_TURN} runs in one turn and summarize any remaining failure.
- A passing run verifies the currently staged snapshot. If files change afterward, run it again.`,
  inputSchema: runPreCommitSchema,
  defaultConsent: "always",
  modifiesState: true,
  isEnabled: (ctx) => ctx.preCommitHookAvailable === true,
  getConsentPreview: () => "Stage all changes and run the pre-commit hook",

  execute: async (_args, ctx) => {
    return appOperationCoordinator.run(
      {
        appId: ctx.appId,
        operation: "run-local-agent-pre-commit",
        resources: ["repository"],
        refuseWhenRecording: "run pre-commit checks",
      },
      async () => {
        const fileMutationCount = ctx.fileMutationCount ?? 0;

        if ((ctx.preCommitRunCount ?? 0) >= MAX_PRE_COMMIT_RUNS_PER_TURN) {
          return complete(
            ctx,
            "Pre-commit run limit reached",
            `The pre-commit hook has already run ${MAX_PRE_COMMIT_RUNS_PER_TURN} times this turn. Do not run it again. Stop editing and summarize what still fails and what you tried.`,
            "warning",
          );
        }

        if (!(await isPreCommitHookAvailable(ctx.appPath))) {
          ctx.preCommitHookAvailable = false;
          return complete(
            ctx,
            "Pre-commit hook unavailable",
            "The configured pre-commit hook is missing or is not executable, so it was not run.",
            "warning",
          );
        }

        const { env: gitEnv, gitLocation } = getGitProcessEnvironment();
        const env = getPackageManagerCommandEnv(gitEnv);
        let stageResult: BufferedProcessResult;
        try {
          await ensureGitLineEndingPolicy({ path: ctx.appPath });
          stageResult = await runBufferedProcess({
            command: gitLocation,
            args: ["add", "--", "."],
            cwd: ctx.appPath,
            env,
            signal: ctx.abortSignal,
            timeoutMs: PRE_COMMIT_STAGING_TIMEOUT_MS,
            maxOutputBytes: 256_000,
            waitForCloseAfterForceKill: true,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          return complete(
            ctx,
            "Pre-commit staging could not start",
            `Git could not stage the workspace before pre-commit. The hook was not run.\n\n${message}`,
            "warning",
          );
        }
        if (stageResult.aborted) {
          return complete(
            ctx,
            "Pre-commit cancelled",
            "Pre-commit was cancelled while staging the workspace. The hook was not run.",
            "warning",
          );
        }
        if (stageResult.timedOut) {
          return complete(
            ctx,
            "Pre-commit staging timed out",
            `Staging the workspace exceeded ${Math.round(PRE_COMMIT_STAGING_TIMEOUT_MS / 60_000)} minute and was stopped. The hook was not run.\n\n${formatPreCommitOutput(stageResult.stdout, stageResult.stderr)}`,
            "warning",
          );
        }
        if (stageResult.code !== 0) {
          return complete(
            ctx,
            "Pre-commit staging failed",
            `Git could not stage the workspace before pre-commit (exit code ${stageResult.code ?? "unknown"}). The hook was not run.\n\n${formatPreCommitOutput(stageResult.stdout, stageResult.stderr)}`,
            "warning",
          );
        }

        let stagedChangesResult: BufferedProcessResult;
        try {
          stagedChangesResult = await runBufferedProcess({
            command: gitLocation,
            args: [
              "-c",
              "core.fsmonitor=false",
              "diff",
              "--cached",
              "--quiet",
              "--no-ext-diff",
              "--no-textconv",
              "--",
            ],
            cwd: ctx.appPath,
            env,
            signal: ctx.abortSignal,
            timeoutMs: PRE_COMMIT_STAGING_TIMEOUT_MS,
            maxOutputBytes: 64_000,
            waitForCloseAfterForceKill: true,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          return complete(
            ctx,
            "Pre-commit snapshot check failed",
            `چاره could not determine whether the staged Git snapshot has changes, so the hook was not run.\n\n${message}`,
            "warning",
          );
        }
        if (
          stagedChangesResult.aborted ||
          stagedChangesResult.timedOut ||
          (stagedChangesResult.code !== 0 && stagedChangesResult.code !== 1)
        ) {
          return complete(
            ctx,
            "Pre-commit snapshot check failed",
            "چاره could not determine whether the staged Git snapshot has changes, so the hook was not run.",
            "warning",
          );
        }
        if (stagedChangesResult.code === 0) {
          return complete(
            ctx,
            "Pre-commit not run",
            "The staged Git snapshot has no changes to verify.",
            "warning",
          );
        }

        const beforeFingerprint = await tryGetGitStateFingerprint(
          ctx.appPath,
          "before",
          ctx.abortSignal,
        );
        if (ctx.abortSignal?.aborted) {
          return complete(
            ctx,
            "Pre-commit cancelled",
            "The pre-commit hook was cancelled before it started.",
            "warning",
          );
        }

        if (
          ctx.preCommitFileMutationCountAtLastRun === fileMutationCount &&
          beforeFingerprint !== undefined &&
          beforeFingerprint === ctx.preCommitGitStateFingerprintAtLastRun
        ) {
          const previous = ctx.preCommitLastRunPassed ? "passed" : "failed";
          return complete(
            ctx,
            "Files unchanged since pre-commit",
            `The last pre-commit run ${previous}, and the staged Git snapshot has not changed since then. Do not rerun it until you make a targeted file change.`,
            "warning",
          );
        }

        const previousRunCount = ctx.preCommitRunCount ?? 0;
        const previousMutationCountAtLastRun =
          ctx.preCommitFileMutationCountAtLastRun;
        ctx.preCommitRunCount = previousRunCount + 1;
        ctx.preCommitFileMutationCountAtLastRun = fileMutationCount;
        ctx.onXmlStream(
          `<chareh-status title="${escapeXmlAttr(`Running pre-commit (${ctx.preCommitRunCount}/${MAX_PRE_COMMIT_RUNS_PER_TURN})`)}"></chareh-status>`,
        );

        let result: BufferedProcessResult;
        try {
          result = await runPreCommitHook({
            path: ctx.appPath,
            signal: ctx.abortSignal,
          });
        } catch (error) {
          // A process that never spawned is not an actual hook run and should not
          // consume the retry budget or require a file edit before retrying.
          ctx.preCommitRunCount = previousRunCount;
          ctx.preCommitFileMutationCountAtLastRun =
            previousMutationCountAtLastRun;
          const message =
            error instanceof Error ? error.message : String(error);
          return complete(
            ctx,
            "Pre-commit could not start",
            `The pre-commit hook process could not be started. This did not consume a run.\n\n${message}`,
            "warning",
          );
        }

        const afterFingerprint = result.aborted
          ? undefined
          : await tryGetGitStateFingerprint(
              ctx.appPath,
              "after",
              ctx.abortSignal,
            );
        const fingerprintUnknown =
          beforeFingerprint === undefined || afterFingerprint === undefined;
        const hookChangedFiles =
          !fingerprintUnknown && beforeFingerprint !== afterFingerprint;
        if (afterFingerprint !== undefined) {
          ctx.preCommitGitStateFingerprintAtLastRun = afterFingerprint;
        }
        const reconciliationNote: string | undefined = undefined;
        if (hookChangedFiles) {
          trackWorkspaceMutation(ctx);
        } else if (fingerprintUnknown && !result.aborted) {
          // Preserve the bounded retry opportunity without claiming that an
          // unmeasurable hook definitely changed the workspace.
          ctx.fileMutationCount = (ctx.fileMutationCount ?? 0) + 1;
        }
        if (
          !result.aborted &&
          !result.timedOut &&
          (hookChangedFiles || fingerprintUnknown)
        ) {
          queueCloudSandboxSnapshotSync({ appId: ctx.appId, fullSync: true });
        }

        if (result.aborted) {
          ctx.preCommitLastRunPassed = false;
          return complete(
            ctx,
            "Pre-commit cancelled",
            "The pre-commit hook was cancelled before it completed.",
            "warning",
          );
        }
        if (result.timedOut) {
          ctx.preCommitLastRunPassed = false;
          const fingerprintNote = fingerprintUnknown
            ? "\n\nchareh could not determine whether the hook changed files. A follow-up run is allowed to verify any hook-generated changes."
            : "";
          return complete(
            ctx,
            "Pre-commit timed out",
            appendNote(
              `The pre-commit hook exceeded ${Math.round(PRE_COMMIT_TIMEOUT_MS / 60_000)} minutes and was stopped.\n\n${formatPreCommitOutput(result.stdout, result.stderr)}${fingerprintNote}`,
              reconciliationNote,
            ),
            "warning",
          );
        }

        const output = formatPreCommitOutput(result.stdout, result.stderr);
        if (result.code !== 0) {
          ctx.preCommitLastRunPassed = false;
          const remaining =
            MAX_PRE_COMMIT_RUNS_PER_TURN - (ctx.preCommitRunCount ?? 0);
          const fingerprintNote = fingerprintUnknown
            ? "\n\nchareh could not determine whether the hook changed files. A follow-up run is allowed to verify any hook-generated changes."
            : "";
          return complete(
            ctx,
            "Pre-commit failed",
            appendNote(
              `Pre-commit failed with exit code ${result.code ?? "unknown"}. Fix the reported errors before retrying. ${remaining} run(s) remain this turn.\n\n${output}${fingerprintNote}`,
              reconciliationNote,
            ),
            "warning",
          );
        }

        ctx.preCommitLastRunPassed = true;
        if (hookChangedFiles) {
          return complete(
            ctx,
            "Pre-commit passed and changed files",
            appendNote(
              `Pre-commit passed, but the hook changed files. Run pre-commit again to verify the resulting files.\n\n${output}`,
              reconciliationNote,
            ),
            "warning",
          );
        }
        if (fingerprintUnknown) {
          return complete(
            ctx,
            "Pre-commit passed; file changes unknown",
            appendNote(
              `Pre-commit passed, but چاره could not determine whether the hook changed files. Run pre-commit once more to verify any hook-generated changes.\n\n${output}`,
              reconciliationNote,
            ),
            "warning",
          );
        }
        return complete(
          ctx,
          "Pre-commit passed",
          `Pre-commit passed. Do not run it again unless files change.\n\n${output}`,
        );
      },
    );
  },
};
