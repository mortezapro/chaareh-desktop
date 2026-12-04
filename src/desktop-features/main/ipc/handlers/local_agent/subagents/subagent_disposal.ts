import { eq } from "drizzle-orm";
import { db } from "@/db";
import { agentThreads, chats } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  closeAndDisposeTurnsForChat,
  waitForMutationActorDrain,
} from "./mutation_activity_tracker";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";
import {
  pendingRuns,
  abortControllers,
  followupRunners,
  followupStarts,
  followupCleanupTimers,
  autoFixOwnerByThread,
  cancelledThreadIds,
  activeRunsByChat,
} from "./subagent_runtime";
import {
  getThread,
  applyThreadLifecycle,
  finishThread,
} from "./subagent_store";
import { SAFE_ABORT_DRAIN_MAX_WAIT_MS } from "./subagent_execution";
import { logger } from "./subagent_events";

/**
 * Close sub-agent admission for a chat and settle every memory-owned run before
 * its database rows can disappear through a chat/app cascade deletion.
 * The returned release callback must be held until the destructive mutation
 * either commits or aborts.
 */
export async function settleSubagentsForChatDeletion(
  chatId: number,
): Promise<() => void> {
  const disposal = subagentDisposalRegistry.beginDisposal(chatId);
  try {
    await disposal.drainAdmissions();
    const threads = await db.query.agentThreads.findMany({
      columns: { id: true, persona: true },
      where: eq(agentThreads.chatId, chatId),
    });
    const threadIds = new Set(threads.map(({ id }) => id));

    for (let index = pendingRuns.length - 1; index >= 0; index--) {
      if (pendingRuns[index].chatId === chatId) {
        pendingRuns.splice(index, 1)[0].activity?.settle();
      }
    }
    for (const { id } of threads) {
      abortControllers.get(id)?.controller.abort();
      followupRunners.delete(id);
      followupStarts.delete(id);
      const cleanupTimer = followupCleanupTimers.get(id);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      followupCleanupTimers.delete(id);
      autoFixOwnerByThread.delete(id);
      cancelledThreadIds.add(id);
      const current = await getThread(id);
      await applyThreadLifecycle(current, { type: "REQUEST_STOP" });
    }

    const actorRunIds = closeAndDisposeTurnsForChat(chatId);

    await disposal.waitForActiveRuns();
    activeRunsByChat.delete(chatId);
    for (const id of threadIds) {
      cancelledThreadIds.delete(id);
      const cleanupTimer = followupCleanupTimers.get(id);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      followupCleanupTimers.delete(id);
    }
    const drainResults = await Promise.all(
      actorRunIds.map((actorRunId) =>
        waitForMutationActorDrain(actorRunId, SAFE_ABORT_DRAIN_MAX_WAIT_MS),
      ),
    );
    if (drainResults.some((drained) => !drained)) {
      void Promise.all(
        actorRunIds.map((actorRunId) => waitForMutationActorDrain(actorRunId)),
      )
        .then(() =>
          Promise.all(
            threads.map(({ id }) =>
              finishThread(
                id,
                "cancelled",
                null,
                "The owning chat deletion was retried after its tool finished.",
              ),
            ),
          ),
        )
        .catch((error) =>
          logger.error(
            "Failed to settle delayed sub-agent cancellation",
            error,
          ),
        );
      throw new charehError(
        "A sub-agent tool is still finishing. Try deleting again shortly.",
        charehErrorKind.Conflict,
      );
    }
    await Promise.all(
      threads.map(({ id }) =>
        finishThread(id, "cancelled", null, "The owning chat was deleted."),
      ),
    );
    return () => disposal.release();
  } catch (error) {
    disposal.release();
    throw error;
  }
}

/** Close admission synchronously while a parent deletion prepares all chats. */
export function blockSubagentAdmissionsForChat(chatId: number): () => void {
  return subagentDisposalRegistry.beginDisposal(chatId).release;
}

export async function settleAllSubagentsForReset(): Promise<() => void> {
  const reset = subagentDisposalRegistry.beginReset();
  const releases: Array<() => void> = [];
  try {
    await reset.drainAdmissions();
    const chatRows = await db.select({ id: chats.id }).from(chats);
    for (const { id } of chatRows) {
      releases.push(await settleSubagentsForChatDeletion(id));
    }
    return () => {
      for (const release of releases.reverse()) release();
      reset.release();
    };
  } catch (error) {
    for (const release of releases.reverse()) release();
    reset.release();
    throw error;
  }
}
