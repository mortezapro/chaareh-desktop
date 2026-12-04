import { and, desc, eq, isNull, or } from "drizzle-orm";
import { reviewTaskName } from "@/shared/reviewTaskName";
import { db } from "@/db";
import { agentThreads, chats, messages } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { withLock } from "@/ipc/utils/lock_utils";
import type { SubagentThreadSummary } from "@/ipc/types";
import { readSettings } from "@/main/settings";
import { type ReviewTarget } from "./review_target";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";
import { assertPro } from "./subagent_permissions";
import {
  preflightPersonaModel,
  reviewerSelectionForChat,
} from "./subagent_models";
import {
  buildCoordinatedReviewTarget,
  markReviewOutdated,
} from "./subagent_review_target";
import {
  isReusableReviewStatus,
  buildReboundReviewState,
  buildAllExcludedReviewResult,
  buildRemediationPrompt,
  errorMessage,
  reviewFollowupAvailability,
} from "./subagent_policy";
import { emit } from "./subagent_events";
import {
  toSummary,
  createThread,
  appendAssistantMessage,
  finishThread,
  getThread,
  getOwnedThread,
  applyThreadLifecycle,
} from "./subagent_store";
import { enqueueRun } from "./subagent_queue";
import { runReview } from "./subagent_execution";
import { followupRunners, autoFixOwnerByThread } from "./subagent_runtime";

export async function startReview(params: {
  chatId: number;
  sourceMessageId: number;
  invocationSource: "review_button" | "auto_review";
  allowWhenAutoReviewDisabled?: boolean;
}): Promise<SubagentThreadSummary> {
  assertPro("reviewer");
  const reviewerModel = await reviewerSelectionForChat(params.chatId);
  await preflightPersonaModel("reviewer", reviewerModel);
  if (
    params.invocationSource === "auto_review" &&
    !params.allowWhenAutoReviewDisabled &&
    readSettings().enableAutoReview !== true
  ) {
    throw new charehError(
      "Automatic review is disabled in Settings.",
      charehErrorKind.Precondition,
    );
  }
  const chat = await db.query.chats.findFirst({
    where: eq(chats.id, params.chatId),
    with: { app: true },
  });
  const source = await db.query.messages.findFirst({
    where: and(
      eq(messages.id, params.sourceMessageId),
      eq(messages.chatId, params.chatId),
    ),
  });
  if (!chat?.app || !source || source.role !== "assistant") {
    throw new charehError(
      "Assistant message or chat not found.",
      charehErrorKind.NotFound,
    );
  }
  const { target, appPath } = await buildCoordinatedReviewTarget({
    chatId: params.chatId,
    baseCommit: source.sourceCommitHash,
    targetCommit: source.commitHash,
  });
  if (!target.diff.trim() && target.exclusions.length === 0) {
    throw new charehError(
      "There are no changes to review.",
      charehErrorKind.Precondition,
    );
  }
  // Every renderer window observes stream completion, but review creation is
  // main-owned. Serialize the reusable-review check with thread creation so
  // concurrent windows cannot both observe a miss and create duplicate rows.
  return withLock(`subagent-review:${params.chatId}:${target.hash}`, () =>
    subagentDisposalRegistry.withAdmission(params.chatId, async () => {
      const existing = await db.query.agentThreads.findFirst({
        where: and(
          eq(agentThreads.chatId, params.chatId),
          eq(agentThreads.reviewDiffHash, target.hash),
          eq(agentThreads.provider, reviewerModel.provider),
          eq(agentThreads.model, reviewerModel.name),
          eq(agentThreads.reasoningEffort, reviewerModel.effortLevel),
        ),
        orderBy: [desc(agentThreads.createdAt)],
      });
      if (existing && isReusableReviewStatus(existing.status)) {
        const existingSourceMessageId = existing.contextJson?.sourceMessageId;
        if (existingSourceMessageId !== params.sourceMessageId) {
          const reboundState = buildReboundReviewState(
            existing.contextJson,
            params.sourceMessageId,
          );
          const [rebound] = await db
            .update(agentThreads)
            .set(reboundState)
            .where(eq(agentThreads.id, existing.id))
            .returning();
          emit(params.chatId, existing.id);
          return toSummary(rebound);
        }
        return toSummary(existing);
      }
      const thread = await createThread({
        chatId: params.chatId,
        persona: "reviewer",
        taskName: reviewTaskName(target.files.length),
        assignment: "Independently review the latest assistant turn's changes.",
        invocationSource: params.invocationSource,
        contextJson: {
          sourceMessageId: params.sourceMessageId,
          files: target.files,
          exclusions: target.exclusions,
        },
        review: target,
      });
      if (!target.diff.trim()) {
        const partial = buildAllExcludedReviewResult(target.exclusions);
        await appendAssistantMessage(thread.id, partial.report);
        await finishThread(thread.id, "partial", partial, partial.report);
        return toSummary(await getThread(thread.id));
      }
      const run = (followup?: string) =>
        enqueueRun({
          threadId: thread.id,
          chatId: params.chatId,
          source: params.invocationSource,
          run: () =>
            runReview(thread.id, chat.app.id, appPath, target, followup),
        });
      followupRunners.set(thread.id, run);
      run();
      return toSummary(thread);
    }),
  );
}

export async function skipReviewAutoFix(
  chatId: number,
  threadId: string,
  remediationFailed = false,
): Promise<void> {
  assertPro("reviewer");
  const thread = await getOwnedThread(chatId, threadId);
  if (remediationFailed && thread.status === "fixing_findings") {
    const result = await applyThreadLifecycle(thread, {
      type: "FAIL_REMEDIATION",
      error: "Review remediation did not complete.",
    });
    autoFixOwnerByThread.delete(threadId);
    if (result === "conflict") {
      throw new charehError(
        "Review remediation changed before failure settlement.",
        charehErrorKind.Conflict,
      );
    }
    return;
  }
  let current = thread;
  while (true) {
    const result = await applyThreadLifecycle(current, {
      type: "SKIP_AUTO_FIX",
    });
    if (result === "applied") break;
    const latest = await getOwnedThread(chatId, threadId);
    if (latest.status === "completed" && !latest.remediationSource) break;
    if (latest.status === "auto_fix_countdown" && !latest.remediationSource) {
      current = latest;
      continue;
    }
    throw new charehError(
      "Automatic fixes have already started for this review.",
      charehErrorKind.Precondition,
    );
  }
  autoFixOwnerByThread.delete(threadId);
}

export async function buildFixFindingsPrompt(
  chatId: number,
  threadId: string,
  remediationSource: "fix_button" | "auto_fix" | "queued_message_override",
): Promise<string> {
  assertPro("reviewer");
  const thread = await getOwnedThread(chatId, threadId);
  if (
    thread.persona !== "reviewer" ||
    !thread.resultJson ||
    Number(thread.resultJson.findingCount ?? 0) <= 0 ||
    thread.status === "partial"
  ) {
    throw new charehError(
      "This review has no findings to fix.",
      charehErrorKind.Precondition,
    );
  }
  const sourceMessageId = Number(thread.contextJson?.sourceMessageId);
  const latest = await db.query.messages.findFirst({
    where: and(
      eq(messages.chatId, chatId),
      eq(messages.role, "assistant"),
      or(
        isNull(messages.isCompactionSummary),
        eq(messages.isCompactionSummary, false),
      ),
    ),
    orderBy: [desc(messages.createdAt), desc(messages.id)],
  });
  const chat = await db.query.chats.findFirst({
    where: eq(chats.id, chatId),
    with: { app: true },
  });
  const source = await db.query.messages.findFirst({
    where: and(eq(messages.id, sourceMessageId), eq(messages.chatId, chatId)),
  });
  if (!chat?.app || !source || latest?.id !== sourceMessageId) {
    throw new charehError(
      "This review is no longer for the latest assistant message.",
      charehErrorKind.Precondition,
    );
  }
  const { target } = await buildCoordinatedReviewTarget({
    chatId,
    baseCommit: source.sourceCommitHash,
    targetCommit: source.commitHash,
  });
  if (target.hash !== thread.reviewDiffHash) {
    await finishThread(
      thread.id,
      "review_outdated",
      thread.resultJson,
      "The review target changed before remediation started.",
    );
    throw new charehError(
      "The reviewed changes have changed. Run Reviewer again.",
      charehErrorKind.Precondition,
    );
  }
  const reviewedFiles = Array.isArray(thread.contextJson?.files)
    ? thread.contextJson.files.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  const prompt = buildRemediationPrompt(
    thread.reviewDiffHash ?? "unknown",
    thread.resultJson,
    reviewedFiles,
  );
  const claim = await applyThreadLifecycle(thread, {
    type: "CLAIM_REMEDIATION",
    source: remediationSource,
  });
  if (claim !== "applied") {
    throw new charehError(
      "Fixes have already been started for this review.",
      charehErrorKind.Conflict,
    );
  }
  return prompt;
}

export async function reconstructReviewerRunner(
  thread: typeof agentThreads.$inferSelect,
): Promise<(assignment: string) => void> {
  const chat = await db.query.chats.findFirst({
    where: eq(chats.id, thread.chatId),
    with: { app: true },
  });
  if (!chat?.app) {
    throw new charehError("Chat app not found.", charehErrorKind.NotFound);
  }
  let target: ReviewTarget;
  let appPath: string;
  try {
    const coordinated = await buildCoordinatedReviewTarget({
      chatId: thread.chatId,
      baseCommit: thread.reviewBaseCommit,
      targetCommit: thread.reviewTargetCommit,
    });
    target = coordinated.target;
    appPath = coordinated.appPath;
  } catch (error) {
    await markReviewOutdated(
      thread,
      `The persisted review target could not be reconstructed: ${errorMessage(error)}`,
    );
    throw new charehError(
      "The reviewed changes are no longer available. Run Reviewer again.",
      charehErrorKind.Precondition,
    );
  }
  const availability = reviewFollowupAvailability(
    thread.reviewDiffHash,
    target,
  );
  if (availability === "outdated") {
    await markReviewOutdated(
      thread,
      "The review target changed before the follow-up started.",
    );
    throw new charehError(
      "The reviewed changes have changed. Run Reviewer again.",
      charehErrorKind.Precondition,
    );
  }
  if (availability === "all_excluded") {
    throw new charehError(
      `Reviewer cannot follow up because every changed file is excluded from automated review: ${target.exclusions.join(", ")}`,
      charehErrorKind.Precondition,
    );
  }
  const run = (followup: string) =>
    enqueueRun({
      threadId: thread.id,
      chatId: thread.chatId,
      source: "followup",
      run: () => runReview(thread.id, chat.app.id, appPath, target, followup),
    });
  followupRunners.set(thread.id, run);
  return run;
}
