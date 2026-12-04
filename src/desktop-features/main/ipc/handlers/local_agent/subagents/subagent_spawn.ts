import crypto from "node:crypto";
import { type ToolSet } from "ai";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { AgentContext } from "../tools/types";
import {
  closeMutationActor,
  createMutationActivityOwner,
  normalizeMutationScope,
  reserveSubagentRun,
  validateMutationScope,
  waitForMutationActorDrain,
  type ActivityHandle,
  type MutationActivityOwner,
} from "./mutation_activity_tracker";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";
import { SUBAGENT_NONTERMINAL_STATUSES } from "./state";
import { assertPro, assertPersonaEnabled } from "./subagent_permissions";
import { preflightPersonaModel } from "./subagent_models";
import { buildSubagentAssignment } from "./subagent_policy";
import {
  createThread,
  getOwnedThread,
  applyThreadLifecycle,
  finishThread,
} from "./subagent_store";
import { enqueueRun } from "./subagent_queue";
import { runThread, SAFE_ABORT_DRAIN_MAX_WAIT_MS } from "./subagent_execution";
import {
  followupRunners,
  cancelledThreadIds,
  abortControllers,
  pendingRuns,
  activeRunsByChat,
} from "./subagent_runtime";
import { logger } from "./subagent_events";

export async function spawnModelSubagent(params: {
  ctx: AgentContext;
  persona: "explorer" | "implementer";
  taskName: string;
  assignment: string;
  scope: string[];
  buildTools: (params: {
    ctx: AgentContext;
    contextOverrides?: Partial<AgentContext>;
    threadId: string;
    persona: "explorer" | "implementer";
    taskName: string;
    scope: string[];
    abortSignal: AbortSignal;
    mutationActivityOwner?: MutationActivityOwner;
  }) => ToolSet;
}): Promise<string> {
  assertPro(params.persona);
  assertPersonaEnabled(
    params.persona,
    params.ctx.canUseImplementerSubagent === true,
  );
  if (params.persona === "implementer" && params.scope.length === 0) {
    throw new charehError(
      "Implementer requires an explicit path scope.",
      charehErrorKind.Validation,
    );
  }
  await preflightPersonaModel(params.persona, params.ctx.managedModelSelection);

  const normalizedScope =
    params.persona === "implementer"
      ? validateMutationScope(params.scope)
      : params.scope.map(normalizeMutationScope);
  const initialAssignment = buildSubagentAssignment(
    params.persona,
    params.assignment,
    normalizedScope,
  );
  const threadId = crypto.randomUUID();
  const thread = await subagentDisposalRegistry.withAdmission(
    params.ctx.chatId,
    async () => {
      if (
        params.persona === "implementer" &&
        !params.ctx.mutationActivityOwner
      ) {
        throw new charehError(
          "Writable sub-agent is missing its owning root turn.",
          charehErrorKind.Precondition,
        );
      }
      const thread = await createThread({
        id: threadId,
        chatId: params.ctx.chatId,
        persona: params.persona,
        taskName: params.taskName,
        assignment: initialAssignment,
        invocationSource: "model",
        contextJson: {
          scope: normalizedScope,
          sourceMessageId: params.ctx.messageId,
        },
      });
      const run = (assignment: string) => {
        let owner: MutationActivityOwner | undefined;
        let activity: ActivityHandle | undefined;
        if (params.persona === "implementer") {
          const rootOwner = params.ctx.mutationActivityOwner!;
          owner = createMutationActivityOwner({
            appId: rootOwner.appId,
            turnId: rootOwner.turnId,
            chatId: rootOwner.chatId,
            threadId: thread.id,
            persona: "implementer",
          });
          activity = reserveSubagentRun(owner);
        }
        enqueueRun({
          threadId: thread.id,
          chatId: params.ctx.chatId,
          source: "model",
          activity,
          run: () =>
            runThread(
              thread.id,
              params.ctx.appId,
              buildSubagentAssignment(
                params.persona,
                assignment,
                normalizedScope,
              ),
              params.ctx,
              (abortSignal, contextOverrides) =>
                params.buildTools({
                  ctx: params.ctx,
                  contextOverrides,
                  threadId: thread.id,
                  persona: params.persona,
                  taskName: params.taskName,
                  scope: normalizedScope,
                  abortSignal,
                  mutationActivityOwner: owner,
                }),
              normalizedScope,
              owner,
              activity,
            ),
        });
      };
      followupRunners.set(thread.id, run);
      run(params.assignment);
      return thread;
    },
  );
  return thread.id;
}

export async function cancelSubagent(
  chatId: number,
  threadId: string,
): Promise<void> {
  assertPro();
  const thread = await getOwnedThread(chatId, threadId);
  if (
    !SUBAGENT_NONTERMINAL_STATUSES.includes(
      thread.status as (typeof SUBAGENT_NONTERMINAL_STATUSES)[number],
    )
  ) {
    return;
  }
  if (thread.status === "stopping") return;
  cancelledThreadIds.add(threadId);
  const activeRun = abortControllers.get(threadId);
  activeRun?.controller.abort();
  const pendingIndex = pendingRuns.findIndex(
    (run) => run.threadId === threadId,
  );
  const schedulerStillOwnsRun =
    activeRunsByChat.get(chatId)?.has(threadId) === true;
  if (pendingIndex >= 0)
    pendingRuns.splice(pendingIndex, 1)[0].activity?.settle();
  await applyThreadLifecycle(thread, { type: "REQUEST_STOP" });
  // An active writer keeps its exact activity tokens until its current tool
  // invocation unwinds. Pending runs are safe to settle because the
  // cancellation tombstone prevents startup.
  if (thread.persona === "implementer" && activeRun?.actorRunId) {
    closeMutationActor(activeRun.actorRunId);
    const drained = await waitForMutationActorDrain(
      activeRun.actorRunId,
      SAFE_ABORT_DRAIN_MAX_WAIT_MS,
    );
    if (!drained) {
      void waitForMutationActorDrain(activeRun.actorRunId)
        .then(() =>
          finishThread(threadId, "cancelled", null, "Cancelled by user."),
        )
        .catch((error) =>
          logger.error(
            "Failed to settle delayed sub-agent cancellation",
            error,
          ),
        );
      return;
    }
  }
  await finishThread(threadId, "cancelled", null, "Cancelled by user.");
  if (pendingIndex >= 0 || (!activeRun && !schedulerStillOwnsRun)) {
    cancelledThreadIds.delete(threadId);
  }
}
