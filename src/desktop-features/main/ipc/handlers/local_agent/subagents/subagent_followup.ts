import { type ToolSet } from "ai";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { SubagentPersona } from "@/ipc/types";
import { isSubagentAcceptingMessages, isSubagentActive } from "@/ipc/types";
import type { AgentContext } from "../tools/types";
import {
  createMutationActivityOwner,
  reserveSubagentRun,
  type ActivityHandle,
  type MutationActivityOwner,
} from "./mutation_activity_tracker";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";
import {
  assertPro,
  assertSubagentFollowupAllowed,
  assertPersonaEnabled,
} from "./subagent_permissions";
import { getOwnedThread, appendThreadMessage } from "./subagent_store";
import { emit } from "./subagent_events";
import { followupRunners } from "./subagent_runtime";
import { enqueueRun, startPendingFollowup } from "./subagent_queue";
import { runThread } from "./subagent_execution";
import { reconstructReviewerRunner } from "./subagent_review";

export async function sendSubagentMessage(
  chatId: number,
  threadId: string,
  content: string,
  abortSignal?: AbortSignal,
): Promise<void> {
  assertPro();
  return subagentDisposalRegistry.withAdmission(chatId, () =>
    sendSubagentMessageAdmitted(chatId, threadId, content, abortSignal),
  );
}

export async function sendSubagentMessageAdmitted(
  chatId: number,
  threadId: string,
  content: string,
  abortSignal?: AbortSignal,
): Promise<void> {
  const append = async () => {
    const current = await getOwnedThread(chatId, threadId);
    if (!isSubagentAcceptingMessages(current.status)) {
      throw new charehError(
        "Messages can only be sent while a sub-agent is active. Use a follow-up assignment to resume an inactive sub-agent.",
        charehErrorKind.Precondition,
      );
    }
    await appendThreadMessage({ threadId, role: "root", content });
    emit(current.chatId, threadId);
  };
  if (abortSignal?.aborted) {
    throw new charehError(
      "Sending the sub-agent message was cancelled.",
      charehErrorKind.UserCancelled,
    );
  }
  await append();
}

export async function followupSubagent(
  chatId: number,
  threadId: string,
  assignment: string,
  currentTurn?: {
    ctx: AgentContext;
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
  },
): Promise<SubagentPersona> {
  assertPro();
  return subagentDisposalRegistry.withAdmission(chatId, () =>
    followupSubagentAdmitted(chatId, threadId, assignment, currentTurn),
  );
}

export async function followupSubagentAdmitted(
  chatId: number,
  threadId: string,
  assignment: string,
  currentTurn?: {
    ctx: AgentContext;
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
  },
): Promise<SubagentPersona> {
  const thread = await getOwnedThread(chatId, threadId);
  assertSubagentFollowupAllowed(thread.status);
  assertPersonaEnabled(
    thread.persona,
    currentTurn?.ctx.canUseImplementerSubagent === true,
  );
  if (thread.persona === "implementer" && !currentTurn) {
    throw new charehError(
      "Implementer follow-ups must run through an active root Agent turn so their changes are verified, deployed, and committed.",
      charehErrorKind.Precondition,
    );
  }
  let run = followupRunners.get(threadId);
  if (currentTurn && thread.persona !== "reviewer") {
    const persona = thread.persona;
    if (currentTurn.ctx.chatId !== chatId) {
      throw new charehError(
        "The follow-up must belong to the current root chat.",
        charehErrorKind.Validation,
      );
    }
    const scope = Array.isArray(thread.contextJson?.scope)
      ? thread.contextJson.scope.filter(
          (value): value is string => typeof value === "string",
        )
      : [];
    run = (nextAssignment: string) => {
      let owner: MutationActivityOwner | undefined;
      let activity: ActivityHandle | undefined;
      if (persona === "implementer") {
        const rootOwner = currentTurn.ctx.mutationActivityOwner;
        if (!rootOwner) {
          throw new charehError(
            "Writable follow-up is missing its owning root turn.",
            charehErrorKind.Precondition,
          );
        }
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
        chatId,
        source: "followup",
        activity,
        run: () =>
          runThread(
            thread.id,
            currentTurn.ctx.appId,
            nextAssignment,
            currentTurn.ctx,
            (abortSignal, contextOverrides) =>
              currentTurn.buildTools({
                ctx: currentTurn.ctx,
                contextOverrides,
                threadId: thread.id,
                persona,
                taskName: thread.taskName,
                scope,
                abortSignal,
                mutationActivityOwner: owner,
              }),
            scope,
            owner,
            activity,
          ),
      });
    };
    followupRunners.set(thread.id, run);
  }
  if (!run && thread.persona === "reviewer") {
    run = await reconstructReviewerRunner(thread);
  }
  if (!run) {
    throw new charehError(
      "This sub-agent was interrupted by an app restart and cannot resume.",
      charehErrorKind.Precondition,
    );
  }
  const selectedRun = run;
  const appendAndSchedule = async () => {
    const current = await getOwnedThread(chatId, threadId);
    const isActive = isSubagentActive(current.status);
    await appendThreadMessage({
      threadId,
      role: "root",
      content: assignment,
    });
    emit(current.chatId, threadId);
    if (!isActive) {
      await startPendingFollowup(threadId, selectedRun, true);
    }
  };
  await appendAndSchedule();
  return thread.persona;
}
