import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { agentMessages, agentThreads } from "@/db/schema";
import { withLock } from "@/ipc/utils/lock_utils";
import { isSubagentActive } from "@/ipc/types";
import { ischarehProEnabled } from "@/lib/schemas";
import { readSettings } from "@/main/settings";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";
import {
  getThread,
  applyThreadLifecycle,
  finishThread,
} from "./subagent_store";
import {
  followupStarts,
  followupRunners,
  pendingRuns,
  activeRunsByChat,
  followupCleanupTimers,
} from "./subagent_runtime";
import { errorMessage } from "./subagent_policy";
import { logger, emit } from "./subagent_events";

export async function startPendingFollowup(
  threadId: string,
  runner?: (assignment: string) => void,
  disposalAdmissionOwned = false,
): Promise<void> {
  if (!disposalAdmissionOwned) {
    const thread = await getThread(threadId);
    return subagentDisposalRegistry.withAdmission(thread.chatId, () =>
      startPendingFollowup(threadId, runner, true),
    );
  }
  await withLock(`subagent-followup:${threadId}`, async () => {
    if (followupStarts.has(threadId)) return;
    const run = runner ?? followupRunners.get(threadId);
    if (!run) return;
    const pending = await db.query.agentMessages.findFirst({
      where: and(
        eq(agentMessages.threadId, threadId),
        eq(agentMessages.consumed, false),
        eq(agentMessages.role, "root"),
      ),
      orderBy: [asc(agentMessages.sequence)],
    });
    if (!pending) return;
    const thread = await getThread(threadId);
    if (isSubagentActive(thread.status)) return;
    const queueFollowup = async () => {
      followupStarts.add(threadId);
      try {
        const lifecycle = await applyThreadLifecycle(thread, {
          type: "QUEUE_FOLLOWUP",
        });
        if (lifecycle !== "applied") return;
        run("Continue by addressing the queued root messages in order.");
      } finally {
        followupStarts.delete(threadId);
      }
    };
    await queueFollowup();
  });
}

export async function schedulePendingFollowup(threadId: string): Promise<void> {
  try {
    await startPendingFollowup(threadId);
  } catch (error) {
    const message = `Failed to schedule queued follow-up: ${errorMessage(error)}`;
    logger.error(`${message} (${threadId})`, error);
    const thread = await getThread(threadId);
    await db
      .update(agentThreads)
      .set({ error: message, updatedAt: new Date() })
      .where(eq(agentThreads.id, threadId));
    emit(thread.chatId, threadId);
  }
}

export function enqueueRun(item: (typeof pendingRuns)[number]): void {
  if (subagentDisposalRegistry.isAdmissionClosed(item.chatId)) {
    item.activity?.settle();
    followupRunners.delete(item.threadId);
    void finishThread(
      item.threadId,
      "cancelled",
      null,
      "The owning chat is being deleted.",
    );
    return;
  }
  if (item.source === "auto_review") {
    for (let index = pendingRuns.length - 1; index >= 0; index--) {
      const pending = pendingRuns[index];
      if (pending.chatId === item.chatId && pending.source === "auto_review") {
        pendingRuns.splice(index, 1)[0].activity?.settle();
        void finishThread(
          pending.threadId,
          "cancelled",
          null,
          "Superseded by a newer auto-review target.",
        );
      }
    }
  }
  if (item.source === "review_button") {
    const firstAutoReview = pendingRuns.findIndex(
      (pending) =>
        pending.chatId === item.chatId && pending.source === "auto_review",
    );
    if (firstAutoReview >= 0) pendingRuns.splice(firstAutoReview, 0, item);
    else pendingRuns.push(item);
  } else {
    pendingRuns.push(item);
  }
  drainRuns(item.chatId);
}

export function drainRuns(chatId: number): void {
  if (subagentDisposalRegistry.isAdmissionClosed(chatId)) return;
  const active = activeRunsByChat.get(chatId) ?? new Set<string>();
  activeRunsByChat.set(chatId, active);
  while (active.size < 3) {
    const index = pendingRuns.findIndex((item) => item.chatId === chatId);
    if (index < 0) break;
    const [item] = pendingRuns.splice(index, 1);
    active.add(item.threadId);
    const run = item
      .run()
      .catch((error) =>
        logger.error(`Sub-agent run ${item.threadId} rejected`, error),
      )
      .finally(() => {
        item.activity?.settle();
        active.delete(item.threadId);
        if (
          active.size === 0 &&
          !pendingRuns.some((run) => run.chatId === chatId)
        ) {
          activeRunsByChat.delete(chatId);
        }
        const cleanupTimer = setTimeout(() => {
          followupCleanupTimers.delete(item.threadId);
          void cleanupFollowupRunnerIfIdle(item.threadId).catch((error) =>
            logger.error(
              `Failed to clean up sub-agent runner ${item.threadId}`,
              error,
            ),
          );
        }, 5_000);
        cleanupTimer.unref();
        const previousCleanupTimer = followupCleanupTimers.get(item.threadId);
        if (previousCleanupTimer) clearTimeout(previousCleanupTimer);
        followupCleanupTimers.set(item.threadId, cleanupTimer);
        drainRuns(chatId);
      });
    void subagentDisposalRegistry.trackActiveRun(chatId, run);
  }
}

export async function cleanupFollowupRunnerIfIdle(
  threadId: string,
): Promise<void> {
  if (pendingRuns.some((run) => run.threadId === threadId)) return;
  const pendingMessage = await db.query.agentMessages.findFirst({
    where: and(
      eq(agentMessages.threadId, threadId),
      eq(agentMessages.role, "root"),
      eq(agentMessages.consumed, false),
    ),
  });
  if (!pendingMessage) followupRunners.delete(threadId);
}

export function watchEntitlement(
  threadId: string,
  controller: AbortController,
): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    if (ischarehProEnabled(readSettings())) return;
    clearInterval(timer);
    controller.abort();
    void finishThread(
      threadId,
      "entitlement_revoked",
      null,
      "چاره Pro entitlement was revoked while this sub-agent was running.",
    ).catch((error) =>
      logger.error(
        `Failed to persist entitlement revocation for ${threadId}`,
        error,
      ),
    );
  }, 500);
  return timer;
}
