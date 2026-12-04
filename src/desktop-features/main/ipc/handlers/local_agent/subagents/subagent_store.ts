import crypto from "node:crypto";
import { type ModelMessage } from "ai";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { agentActivities, agentMessages, agentThreads } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { withLock } from "@/ipc/utils/lock_utils";
import type {
  SubagentActivity,
  SubagentMessage,
  SubagentPersona,
  SubagentThreadSummary,
} from "@/ipc/types";
import { type ReviewTarget } from "./review_target";
import {
  applySubagentLifecycleTransition,
  type SubagentLifecyclePatch,
} from "./controller";
import { SUBAGENT_NONTERMINAL_STATUSES, subagentLifecycleState } from "./state";
import type { SubagentLifecycleEvent } from "./transition";
import { assertPro } from "./subagent_permissions";
import { emit } from "./subagent_events";
import { buildBoundedModelHistory } from "./subagent_policy";
import { MODELS, reviewerSelectionForChat } from "./subagent_models";

export const MAX_ACTIVITY_XML_CHARS = 200_000;

export const MAX_ACTIVITY_OUTPUT_CHARS = 200_000;

export async function recoverInterruptedSubagents(): Promise<void> {
  const interrupted = await db.query.agentThreads.findMany({
    where: inArray(agentThreads.status, [...SUBAGENT_NONTERMINAL_STATUSES]),
  });
  for (const thread of interrupted) {
    await applyThreadLifecycle(thread, { type: "INTERRUPT_FOR_RESTART" });
  }
}

export async function listSubagents(
  chatId: number,
): Promise<SubagentThreadSummary[]> {
  assertPro();
  const rows = await db.query.agentThreads.findMany({
    where: eq(agentThreads.chatId, chatId),
    orderBy: [desc(agentThreads.createdAt)],
  });
  return rows.map(toSummary);
}

export async function getSubagentMessages(chatId: number, threadId: string) {
  assertPro();
  await getOwnedThread(chatId, threadId);
  const rows = await db.query.agentMessages.findMany({
    where: eq(agentMessages.threadId, threadId),
    orderBy: [asc(agentMessages.sequence)],
  });
  return rows.map((row): SubagentMessage => ({
    id: row.id,
    threadId: row.threadId,
    sequence: row.sequence,
    messageId: row.messageId,
    role: row.role,
    content: row.content,
    consumed: row.consumed,
    createdAt: row.createdAt,
  }));
}

export async function getSubagentActivities(
  chatId: number,
  threadId: string,
): Promise<SubagentActivity[]> {
  assertPro();
  await getOwnedThread(chatId, threadId);
  const rows = await db.query.agentActivities.findMany({
    where: eq(agentActivities.threadId, threadId),
    orderBy: [asc(agentActivities.sequence)],
  });
  return rows.map(toActivitySummary);
}

export async function updateSubagentActivity(params: {
  chatId: number;
  threadId: string;
  toolCallId: string;
  toolName: string;
  status: "pending" | "completed" | "error" | "aborted";
  presentationXml: string;
  inputJson?: Record<string, unknown>;
  outputText?: string;
  error?: string;
}): Promise<void> {
  await withLock(`subagent-activity:${params.threadId}`, async () => {
    const existing = await db.query.agentActivities.findFirst({
      where: and(
        eq(agentActivities.threadId, params.threadId),
        eq(agentActivities.toolCallId, params.toolCallId),
      ),
    });
    if (
      existing &&
      existing.status !== "pending" &&
      params.status === "pending"
    ) {
      return;
    }
    const presentationXml = params.presentationXml.slice(
      0,
      MAX_ACTIVITY_XML_CHARS,
    );
    const completedAt = params.status === "pending" ? null : new Date();
    const outputText = params.outputText?.slice(0, MAX_ACTIVITY_OUTPUT_CHARS);
    if (existing) {
      await db
        .update(agentActivities)
        .set({
          status: params.status,
          presentationXml,
          inputJson: params.inputJson ?? existing.inputJson,
          outputText: outputText ?? existing.outputText,
          error: params.error ?? null,
          completedAt,
        })
        .where(eq(agentActivities.id, existing.id));
    } else {
      const latest = await db.query.agentActivities.findFirst({
        where: eq(agentActivities.threadId, params.threadId),
        orderBy: [desc(agentActivities.sequence)],
      });
      await db.insert(agentActivities).values({
        threadId: params.threadId,
        sequence: (latest?.sequence ?? 0) + 1,
        toolCallId: params.toolCallId,
        toolName: params.toolName,
        status: params.status,
        presentationXml,
        inputJson: params.inputJson ?? null,
        outputText: outputText ?? null,
        error: params.error ?? null,
        completedAt,
      });
    }
  });
  emit(params.chatId, params.threadId);
}

export async function recordModelUsage(
  threadId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    toolCallCount: number;
  },
): Promise<void> {
  const thread = await getThread(threadId);
  await db
    .update(agentThreads)
    .set({
      inputTokens: thread.inputTokens + usage.inputTokens,
      outputTokens: thread.outputTokens + usage.outputTokens,
      toolCallCount: thread.toolCallCount + usage.toolCallCount,
      updatedAt: new Date(),
    })
    .where(eq(agentThreads.id, threadId));
  emit(thread.chatId, threadId);
}

export async function buildModelHistory(
  threadId: string,
  currentAssignment: string,
): Promise<ModelMessage[]> {
  const thread = await getThread(threadId);
  const rows = await db.query.agentMessages.findMany({
    where: eq(agentMessages.threadId, threadId),
    orderBy: [asc(agentMessages.sequence)],
  });
  return buildBoundedModelHistory({
    originalAssignment: thread.assignment,
    currentAssignment,
    messages: rows,
  });
}

export async function createThread(params: {
  id?: string;
  chatId: number;
  persona: SubagentPersona;
  taskName: string;
  assignment: string;
  invocationSource: "model" | "review_button" | "auto_review" | "followup";
  contextJson: Record<string, unknown>;
  review?: ReviewTarget;
}) {
  const defaults =
    params.persona === "reviewer"
      ? await reviewerSelectionForChat(params.chatId).then((selection) => ({
          provider: selection.provider,
          name: selection.name,
          effort: selection.effortLevel,
        }))
      : MODELS[params.persona];
  const [row] = await db
    .insert(agentThreads)
    .values({
      id: params.id ?? crypto.randomUUID(),
      chatId: params.chatId,
      persona: params.persona,
      taskName: params.taskName,
      assignment: params.assignment,
      status: "queued",
      provider: defaults.provider,
      model: defaults.name,
      reasoningEffort: defaults.effort,
      invocationSource: params.invocationSource,
      contextJson: params.contextJson,
      reviewBaseCommit: params.review?.baseCommit,
      reviewTargetCommit: params.review?.targetCommit,
      reviewDiffHash: params.review?.hash,
    })
    .returning();
  emit(params.chatId, row.id);
  return row;
}

export async function applyThreadLifecycle(
  thread: typeof agentThreads.$inferSelect,
  event: SubagentLifecycleEvent,
): Promise<"applied" | "ignored" | "conflict"> {
  const state = subagentLifecycleState({
    status: thread.status,
    remediationSource: thread.remediationSource,
  });
  const result = await applySubagentLifecycleTransition({
    state,
    event,
    persist: async (expected, patch) => {
      const updated = await db
        .update(agentThreads)
        .set(patch as SubagentLifecyclePatch)
        .where(
          and(
            eq(agentThreads.id, thread.id),
            eq(agentThreads.status, expected.status),
            expected.remediationSource === null
              ? isNull(agentThreads.remediationSource)
              : eq(agentThreads.remediationSource, expected.remediationSource),
          ),
        )
        .returning({ id: agentThreads.id });
      return updated.length > 0;
    },
  });
  if (result.kind === "applied") emit(thread.chatId, thread.id);
  return result.kind;
}

export async function updateStatus(
  threadId: string,
  _status: "running",
): Promise<boolean> {
  const thread = await getThread(threadId);
  const result = await applyThreadLifecycle(thread, { type: "START" });
  return result === "applied";
}

export async function finishThread(
  threadId: string,
  status:
    | "completed"
    | "partial"
    | "failed"
    | "cancelled"
    | "review_outdated"
    | "entitlement_revoked",
  resultJson: Record<string, unknown> | null,
  error: string | null,
): Promise<void> {
  const thread = await getThread(threadId);
  await applyThreadLifecycle(thread, {
    type: "FINISH",
    status,
    resultJson,
    error,
  });
}

export async function appendAssistantMessage(
  threadId: string,
  content: string,
): Promise<void> {
  await appendThreadMessage({
    threadId,
    role: "assistant",
    content,
  });
}

export async function appendThreadMessage(params: {
  threadId: string;
  role: "root" | "assistant" | "system";
  content: string;
}): Promise<void> {
  await withLock(`subagent-message:${params.threadId}`, async () => {
    const latest = await db.query.agentMessages.findFirst({
      where: eq(agentMessages.threadId, params.threadId),
      orderBy: [desc(agentMessages.sequence)],
    });
    await db.insert(agentMessages).values({
      threadId: params.threadId,
      sequence: (latest?.sequence ?? 0) + 1,
      messageId: crypto.randomUUID(),
      role: params.role,
      content: params.content,
    });
  });
}

export async function getThread(threadId: string) {
  const thread = await db.query.agentThreads.findFirst({
    where: eq(agentThreads.id, threadId),
  });
  if (!thread)
    throw new charehError(
      "Sub-agent thread not found.",
      charehErrorKind.NotFound,
    );
  return thread;
}

export async function getOwnedThread(chatId: number, threadId: string) {
  const thread = await db.query.agentThreads.findFirst({
    where: and(eq(agentThreads.id, threadId), eq(agentThreads.chatId, chatId)),
  });
  if (!thread)
    throw new charehError(
      "Sub-agent thread not found.",
      charehErrorKind.NotFound,
    );
  return thread;
}

export function toSummary(
  row: typeof agentThreads.$inferSelect,
): SubagentThreadSummary {
  return {
    id: row.id,
    chatId: row.chatId,
    persona: row.persona,
    taskName: row.taskName,
    assignment: row.assignment,
    status: row.status,
    provider: row.provider,
    model: row.model,
    reasoningEffort: row.reasoningEffort,
    result: row.resultJson,
    reviewBaseCommit: row.reviewBaseCommit,
    reviewTargetCommit: row.reviewTargetCommit,
    reviewDiffHash: row.reviewDiffHash,
    sourceMessageId:
      typeof row.contextJson?.sourceMessageId === "number"
        ? row.contextJson.sourceMessageId
        : null,
    invocationSource: row.invocationSource,
    remediationSource: row.remediationSource,
    autoFixAt: row.autoFixAt,
    error: row.error,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    toolCallCount: row.toolCallCount,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    updatedAt: row.updatedAt,
  };
}

export function toActivitySummary(
  row: typeof agentActivities.$inferSelect,
): SubagentActivity {
  return {
    id: row.id,
    threadId: row.threadId,
    sequence: row.sequence,
    toolCallId: row.toolCallId,
    toolName: row.toolName,
    status: row.status,
    presentationXml: row.presentationXml,
    error: row.error,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
  };
}
