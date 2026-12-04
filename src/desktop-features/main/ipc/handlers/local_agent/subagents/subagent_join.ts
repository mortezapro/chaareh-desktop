import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agentActivities, agentMessages } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { SubagentThreadSummary } from "@/ipc/types";
import {
  describeTurnActivity,
  tryBeginTurnFinalization,
} from "./mutation_activity_tracker";
import type { ImplementerJoinSummary } from "./subagent_failure_reporting";
import { assertPro } from "./subagent_permissions";
import { getOwnedThread, toSummary, toActivitySummary } from "./subagent_store";
import { followupRunners } from "./subagent_runtime";
import { schedulePendingFollowup } from "./subagent_queue";
import {
  isSubagentJoinReady,
  isAcceptableImplementerJoinStatus,
} from "./subagent_policy";
import { waitForAbortableDelay } from "./subagent_abort";

export const ROOT_FINALIZATION_MAX_WAIT_MS = 20 * 60 * 1000;

export async function withFinalizationAdmission<T>(params: {
  abortSignal?: AbortSignal;
  deadlineAt: number;
  operation: () => Promise<T>;
}): Promise<T> {
  assertFinalizationWaitActive(params.abortSignal, params.deadlineAt);
  return params.operation();
}

export async function waitForSubagents(
  chatId: number,
  threadIds: string[],
  abortSignal?: AbortSignal,
  timeoutMs = ROOT_FINALIZATION_MAX_WAIT_MS,
): Promise<SubagentThreadSummary[]> {
  assertPro();
  const deadlineAt = Date.now() + timeoutMs;
  const uniqueIds = [...new Set(threadIds)];
  await Promise.all(uniqueIds.map((id) => getOwnedThread(chatId, id)));
  while (true) {
    if (abortSignal?.aborted) {
      throw new charehError(
        "Waiting for sub-agents was cancelled.",
        charehErrorKind.UserCancelled,
      );
    }
    if (Date.now() >= deadlineAt) {
      throw new charehError(
        "Timed out waiting for sub-agents to finish.",
        charehErrorKind.Conflict,
      );
    }
    const rows = await Promise.all(
      uniqueIds.map((id) => getOwnedThread(chatId, id)),
    );
    const pendingRootMessages = await db.query.agentMessages.findMany({
      where: and(
        inArray(agentMessages.threadId, uniqueIds),
        eq(agentMessages.consumed, false),
        eq(agentMessages.role, "root"),
      ),
    });
    const threadsWithPendingMessages = new Set(
      pendingRootMessages.map((message) => message.threadId),
    );
    await Promise.all(
      rows
        .filter(
          (row) =>
            row.status === "completed" &&
            threadsWithPendingMessages.has(row.id) &&
            followupRunners.has(row.id),
        )
        .map((row) => schedulePendingFollowup(row.id)),
    );
    if (
      rows.every((row) =>
        isSubagentJoinReady(
          row.status,
          threadsWithPendingMessages.has(row.id),
          followupRunners.has(row.id),
        ),
      )
    ) {
      return rows.map(toSummary);
    }
    await waitForAbortableDelay(250, abortSignal);
  }
}

export async function waitForOwnedSubagentsAndSealTurn(
  chatId: number,
  threadIds: string[],
  turnId: string,
  abortSignal?: AbortSignal,
): Promise<ImplementerJoinSummary[]> {
  const deadlineAt = Date.now() + ROOT_FINALIZATION_MAX_WAIT_MS;
  while (true) {
    assertFinalizationWaitActive(abortSignal, deadlineAt, turnId);
    const summaries =
      threadIds.length > 0
        ? await waitForSubagents(
            chatId,
            threadIds,
            abortSignal,
            Math.max(1, deadlineAt - Date.now()),
          )
        : [];
    const finalized = await withFinalizationAdmission({
      abortSignal,
      deadlineAt,
      operation: async () => {
        assertFinalizationWaitActive(abortSignal, deadlineAt, turnId);
        const pending =
          threadIds.length === 0
            ? []
            : await db.query.agentMessages.findMany({
                where: and(
                  inArray(agentMessages.threadId, [...new Set(threadIds)]),
                  eq(agentMessages.consumed, false),
                  eq(agentMessages.role, "root"),
                ),
              });
        const pendingIds = new Set(pending.map((message) => message.threadId));
        const rows = await Promise.all(
          [...new Set(threadIds)].map((id) => getOwnedThread(chatId, id)),
        );
        if (
          !rows.every((row) =>
            isSubagentJoinReady(
              row.status,
              pendingIds.has(row.id),
              followupRunners.has(row.id),
            ),
          )
        ) {
          return false;
        }
        return tryBeginTurnFinalization(turnId);
      },
    });
    if (finalized) {
      return Promise.all(
        summaries.map(async (summary) => {
          if (isAcceptableImplementerJoinStatus(summary.status)) {
            return { ...summary, latestActivity: null };
          }
          const activity = await db.query.agentActivities.findFirst({
            where: eq(agentActivities.threadId, summary.id),
            orderBy: [desc(agentActivities.sequence)],
          });
          return {
            ...summary,
            latestActivity: activity ? toActivitySummary(activity) : null,
          };
        }),
      );
    }
    await waitForAbortableDelay(250, abortSignal);
  }
}

export function assertFinalizationWaitActive(
  abortSignal: AbortSignal | undefined,
  deadlineAt: number,
  turnId?: string,
): void {
  if (abortSignal?.aborted) {
    throw new charehError(
      "Waiting to finalize the app was cancelled.",
      charehErrorKind.UserCancelled,
    );
  }
  if (Date.now() >= deadlineAt) {
    // Name only this turn's blocking actor/activity; unrelated chats continue.
    const blocker = turnId ? describeTurnActivity(turnId) : null;
    throw new charehError(
      `Timed out waiting to finalize this turn's app changes. ${
        blocker ??
        "Owned agent work may still be active; other chats can continue."
      }`,
      charehErrorKind.Conflict,
    );
  }
}
