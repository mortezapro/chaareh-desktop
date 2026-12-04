import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { agentThreads, messages } from "@/db/schema";
import { charehErrorKind, ischarehError } from "@/errors/chareh_error";
import type { SubagentThreadSummary } from "@/ipc/types";
import { isSubagentActive } from "@/ipc/types";
import { ischarehProEnabled } from "@/lib/schemas";
import { readSettings } from "@/main/settings";
import { startReview, buildFixFindingsPrompt } from "./subagent_review";
import {
  toSummary,
  getThread,
  getOwnedThread,
  applyThreadLifecycle,
} from "./subagent_store";
import { autoFixOwnerByThread } from "./subagent_runtime";
import { isLiveCaller } from "./subagent_events";
import {
  assertAutoReviewNotAborted,
  waitForAbortableDelay,
} from "./subagent_abort";
import { buildPromptForPersistedReview } from "./subagent_policy";

export const AUTO_REVIEW_BARRIER_MAX_WAIT_MS = 10 * 60 * 1000;

export async function runAutoReviewBarrier(params: {
  chatId: number;
  verification?: boolean;
  autoFix?: boolean;
  callerId?: number;
  abortSignal?: AbortSignal;
  deadlineAt?: number;
}): Promise<{
  outcome:
    | "released"
    | "skipped"
    | "waiting"
    | "fix_required"
    | "verification_failed";
  threadId?: string;
  prompt?: string;
}> {
  params.deadlineAt ??= Date.now() + AUTO_REVIEW_BARRIER_MAX_WAIT_MS;
  const settings = readSettings();
  const isPro = ischarehProEnabled(settings);
  if ((!settings.enableAutoReview && !params.verification) || !isPro) {
    return { outcome: "skipped" };
  }
  const latest = await db.query.messages.findFirst({
    where: and(
      eq(messages.chatId, params.chatId),
      eq(messages.role, "assistant"),
      or(
        isNull(messages.isCompactionSummary),
        eq(messages.isCompactionSummary, false),
      ),
    ),
    orderBy: [desc(messages.createdAt), desc(messages.id)],
  });
  if (!latest) return { outcome: "skipped" };
  let summary: SubagentThreadSummary;
  try {
    summary = await startReview({
      chatId: params.chatId,
      sourceMessageId: latest.id,
      invocationSource: "auto_review",
      allowWhenAutoReviewDisabled: params.verification === true,
    });
  } catch (error) {
    if (
      !ischarehError(error) ||
      (error.kind !== charehErrorKind.Precondition &&
        error.kind !== charehErrorKind.NotFound)
    ) {
      throw error;
    }
    if (params.verification) {
      return { outcome: "verification_failed" };
    }
    return { outcome: "released" };
  }
  while (isSubagentActive(summary.status)) {
    if (!(await waitForAutoReviewPoll(params))) {
      return { outcome: "waiting", threadId: summary.id };
    }
    summary = toSummary(await getThread(summary.id));
  }
  if (params.verification) {
    const findingCount = Number(summary.result?.findingCount ?? 0);
    if (summary.status !== "completed" || findingCount > 0) {
      return { outcome: "verification_failed", threadId: summary.id };
    }
    await completeRemediatedReviews(params.chatId);
    return { outcome: "released", threadId: summary.id };
  }
  const completedReview = await getOwnedThread(params.chatId, summary.id);
  if (completedReview.remediationSource) {
    if (
      completedReview.status === "fixing_findings" &&
      completedReview.remediationSource === "queued_message_override"
    ) {
      const owner = autoFixOwnerByThread.get(summary.id);
      if (
        owner !== undefined &&
        owner !== params.callerId &&
        isLiveCaller(owner)
      ) {
        return waitForAutoFixOwner(params, summary.id, owner);
      }
      assertAutoReviewNotAborted(params.abortSignal);
      autoFixOwnerByThread.set(summary.id, params.callerId ?? 0);
      return {
        outcome: "fix_required",
        threadId: summary.id,
        prompt: buildPromptForPersistedReview(completedReview),
      };
    }
    return { outcome: "released", threadId: summary.id };
  }
  const findingCount = Number(summary.result?.findingCount ?? 0);
  if (params.autoFix === false) {
    return { outcome: "released", threadId: summary.id };
  }
  if (summary.status === "auto_fix_countdown") {
    const owner = autoFixOwnerByThread.get(summary.id);
    if (
      owner !== undefined &&
      owner !== params.callerId &&
      isLiveCaller(owner)
    ) {
      return waitForAutoFixOwner(params, summary.id, owner);
    }
    assertAutoReviewNotAborted(params.abortSignal);
    autoFixOwnerByThread.set(summary.id, params.callerId ?? 0);
  } else if (summary.status !== "completed" || findingCount === 0) {
    return { outcome: "released", threadId: summary.id };
  }
  let autoFixAt = completedReview.autoFixAt ?? new Date(Date.now() + 10_000);
  if (summary.status === "completed") {
    assertAutoReviewNotAborted(params.abortSignal);
    const countdownClaim = await applyThreadLifecycle(completedReview, {
      type: "BEGIN_AUTO_FIX_COUNTDOWN",
      autoFixAtMs: autoFixAt.getTime(),
    });
    if (countdownClaim !== "applied") {
      const owner = autoFixOwnerByThread.get(summary.id);
      if (
        owner !== undefined &&
        owner !== params.callerId &&
        isLiveCaller(owner)
      ) {
        return waitForAutoFixOwner(params, summary.id, owner);
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
      return runAutoReviewBarrier(params);
    }
    if (params.abortSignal?.aborted) {
      const claimed = await getOwnedThread(params.chatId, summary.id);
      await applyThreadLifecycle(claimed, { type: "SKIP_AUTO_FIX" });
      autoFixOwnerByThread.delete(summary.id);
      assertAutoReviewNotAborted(params.abortSignal);
    }
    autoFixOwnerByThread.set(summary.id, params.callerId ?? 0);
  }
  while (Date.now() < autoFixAt.getTime()) {
    if (!(await waitForAutoReviewPoll(params))) {
      return { outcome: "waiting", threadId: summary.id };
    }
  }
  const afterCountdown = await getOwnedThread(params.chatId, summary.id);
  if (afterCountdown.status !== "auto_fix_countdown") {
    autoFixOwnerByThread.delete(summary.id);
    return { outcome: "released", threadId: summary.id };
  }
  try {
    assertAutoReviewNotAborted(params.abortSignal);
    return {
      outcome: "fix_required",
      threadId: summary.id,
      prompt: await buildFixFindingsPrompt(
        params.chatId,
        summary.id,
        "queued_message_override",
      ),
    };
  } catch (error) {
    const current = await getOwnedThread(params.chatId, summary.id);
    if (current.status === "completed" && !current.remediationSource) {
      autoFixOwnerByThread.delete(summary.id);
      return { outcome: "released", threadId: summary.id };
    }
    await applyThreadLifecycle(current, { type: "SKIP_AUTO_FIX" });
    autoFixOwnerByThread.delete(summary.id);
    throw error;
  }
}

export async function completeRemediatedReviews(chatId: number): Promise<void> {
  const completed = await db.query.agentThreads.findMany({
    where: and(
      eq(agentThreads.chatId, chatId),
      eq(agentThreads.persona, "reviewer"),
      eq(agentThreads.status, "fixing_findings"),
    ),
  });
  for (const thread of completed) {
    if (
      (await applyThreadLifecycle(thread, {
        type: "COMPLETE_REMEDIATION",
      })) === "applied"
    ) {
      autoFixOwnerByThread.delete(thread.id);
    }
  }
}

export async function waitForAutoFixOwner(
  params: Parameters<typeof runAutoReviewBarrier>[0],
  threadId: string,
  owner: number,
): ReturnType<typeof runAutoReviewBarrier> {
  while (isLiveCaller(owner)) {
    const thread = await getOwnedThread(params.chatId, threadId);
    if (
      thread.status !== "auto_fix_countdown" &&
      thread.status !== "fixing_findings"
    ) {
      return { outcome: "released", threadId };
    }
    if (!(await waitForAutoReviewPoll(params))) {
      return { outcome: "waiting", threadId };
    }
  }
  return runAutoReviewBarrier(params);
}

export async function waitForAutoReviewPoll(
  params: Parameters<typeof runAutoReviewBarrier>[0],
): Promise<boolean> {
  if (Date.now() >= (params.deadlineAt ?? 0)) return false;
  await waitForAbortableDelay(250, params.abortSignal);
  return Date.now() < (params.deadlineAt ?? 0);
}
