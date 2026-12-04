import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chats } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  taskExperienceContracts,
  tokenBudgetSchema,
} from "../types/task_experience";
import { cloudRun } from "../types/managed_ai";
import { createTypedHandler } from "./base";
import {
  getManagedBinding,
  managedBindingsForChat,
  managedTaskKey,
  updateManagedBinding,
} from "../services/managed_task_store";
import { managedJSON, managedRequest } from "../utils/managed_ai";
import { creditFunding } from "../services/credit_billing";
import {
  resolveTaskApproval,
  requestTaskReestimate,
  setTaskCap,
  taskApproval,
  taskCap,
  taskIsActive,
  taskObservation,
} from "../services/task_observations";
import {
  changeProjectMemory,
  readProjectMemory,
} from "../services/project_memory";
import { appOperationCoordinator } from "../services/app_operation_coordinator";

async function localChat(chatId: number) {
  const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });
  if (!chat)
    throw new charehError("Conversation not found.", charehErrorKind.NotFound);
  return chat;
}
async function boundRun(chatId: number, runId: string) {
  await localChat(chatId);
  const key = await managedTaskKey(chatId);
  const primary = await getManagedBinding(key);
  const related =
    primary?.runId === runId
      ? { key, binding: primary }
      : (await managedBindingsForChat(chatId)).find(
          (entry) => entry.binding.runId === runId,
        );
  if (!related)
    throw new charehError(
      "This run does not belong to this chat and account.",
      charehErrorKind.Conflict,
    );
  return related;
}
export function registerTaskExperienceHandlers() {
  createTypedHandler(
    taskExperienceContracts.extendTokenBudget,
    async (_, input) => {
      await boundRun(input.chatId, input.runId);
      const response = await managedRequest(
        `/runs/${input.runId}/task-budget`,
        {},
        "POST",
        AbortSignal.timeout(30000),
        input.idempotencyKey,
      );
      const result = cloudRun.parse(await response.json());
      const key = await managedTaskKey(input.chatId);
      if (await getManagedBinding(key))
        await updateManagedBinding(key, (current) => ({
          ...current!,
          budgetContinuation: true,
        }));
      return result;
    },
  );
  createTypedHandler(
    taskExperienceContracts.snapshot,
    async (_, { chatId }) => {
      await localChat(chatId);
      const key = await managedTaskKey(chatId);
      const binding = await getManagedBinding(key);
      const run = binding?.runId
        ? cloudRun.parse(await managedJSON(`/runs/${binding.runId}`))
        : null;
      const relatedRuns = await Promise.all(
        (await managedBindingsForChat(chatId))
          .filter((entry) => entry.key !== key && entry.binding.runId)
          .map(async (entry) =>
            cloudRun.parse(await managedJSON(`/runs/${entry.binding.runId}`)),
          ),
      );
      return {
        observation: taskObservation(key),
        run,
        relatedRuns,
        pendingStart: Boolean(binding?.pendingStart && !taskIsActive(key)),
        recoverable: Boolean(
          run &&
          !taskIsActive(key) &&
          (!binding?.settled ||
            [
              "queued",
              "running",
              "awaiting_tool_results",
              "budget_paused",
            ].includes(run.status)) &&
          [
            "queued",
            "running",
            "awaiting_tool_results",
            "budget_paused",
            "completed",
            "incomplete",
          ].includes(run.status),
        ),
        cap: taskCap(key) ?? (await creditFunding()).maxSpendMicrocredits,
        approval: taskApproval(key),
        tokenBudget:
          binding?.budgetTaskId && run
            ? tokenBudgetSchema.parse(
                await managedJSON(`/runs/${run.id}/task-budget`),
              )
            : null,
      };
    },
  );
  createTypedHandler(taskExperienceContracts.approve, async (_, input) => {
    await localChat(input.chatId);
    resolveTaskApproval(
      await managedTaskKey(input.chatId),
      input.approvalId,
      input.approved,
    );
  });
  createTypedHandler(taskExperienceContracts.reestimate, async (_, input) => {
    await localChat(input.chatId);
    requestTaskReestimate(
      await managedTaskKey(input.chatId),
      input.approvalId,
      input.cap,
    );
  });
  createTypedHandler(
    taskExperienceContracts.setCap,
    async (_, { chatId, cap }) => {
      await localChat(chatId);
      const key = await managedTaskKey(chatId);
      if (taskApproval(key) || taskIsActive(key))
        throw new charehError(
          "Change the cap of the active run instead.",
          charehErrorKind.Precondition,
        );
      setTaskCap(key, cap);
    },
  );
  createTypedHandler(taskExperienceContracts.increaseCap, async (_, input) => {
    await boundRun(input.chatId, input.runId);
    const response = await managedRequest(
      `/runs/${input.runId}/budget`,
      { maxSpendMicrocredits: input.cap },
      "POST",
      AbortSignal.timeout(30000),
      input.idempotencyKey,
    );
    return cloudRun.parse(await response.json());
  });
  createTypedHandler(
    taskExperienceContracts.recover,
    async (_, { chatId, runId }) => {
      await localChat(chatId);
      const key = await managedTaskKey(chatId);
      const binding = await getManagedBinding(key);
      if (!runId && !binding?.pendingStart)
        throw new charehError(
          "No saved task is available.",
          charehErrorKind.NotFound,
        );
      if (runId && binding?.runId !== runId)
        throw new charehError(
          "Resume the original desktop task from this chat.",
          charehErrorKind.Conflict,
        );
      if (taskIsActive(key))
        throw new charehError(
          "The task is already executing in this chat.",
          charehErrorKind.Precondition,
        );
      const run = runId
        ? cloudRun.parse(await managedJSON(`/runs/${runId}`))
        : null;
      if (run?.canExecuteTools === false)
        throw new charehError(
          "Resume this task from the original signed-in desktop session. Tool execution cannot be transferred to another session.",
          charehErrorKind.Precondition,
        );
      if (
        run &&
        ![
          "queued",
          "running",
          "awaiting_tool_results",
          "completed",
          "incomplete",
          "budget_paused",
        ].includes(run.status)
      )
        throw new charehError(
          "This run has ended. Send a follow-up to continue from the current project.",
          charehErrorKind.Precondition,
        );
      await updateManagedBinding(key, (current) => ({
        ...current!,
        recover: true,
      }));
    },
  );
  createTypedHandler(
    taskExperienceContracts.cancelRecovery,
    async (_, { chatId }) => {
      await localChat(chatId);
      const key = await managedTaskKey(chatId);
      if (await getManagedBinding(key))
        await updateManagedBinding(key, (current) => ({
          ...current!,
          recover: false,
        }));
    },
  );
  createTypedHandler(taskExperienceContracts.memory, async (_, { chatId }) =>
    readProjectMemory((await localChat(chatId)).appId),
  );
  createTypedHandler(
    taskExperienceContracts.forget,
    async (_, { chatId, id, revision }) => {
      const chat = await localChat(chatId);
      await appOperationCoordinator.run(
        {
          appId: chat.appId,
          operation: "forget-project-decision",
          resources: ["metadata"],
        },
        async () => {
          await changeProjectMemory(chat.appId, (memory) => {
            if (memory.revision !== revision)
              throw new charehError(
                "Project memory changed. Refresh before removing this decision.",
                charehErrorKind.Conflict,
              );
            memory.decisions = memory.decisions.filter(
              (entry) => entry.id !== id,
            );
          });
        },
      );
    },
  );
}
