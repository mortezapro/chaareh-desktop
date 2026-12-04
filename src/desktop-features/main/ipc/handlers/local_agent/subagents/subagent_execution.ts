import { projectToolEvidenceMessages } from "../tool_evidence";
import { stepCountIs, streamText, type ToolSet } from "ai";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agentMessages, agentThreads } from "@/db/schema";
import { getModelClient } from "@/ipc/utils/get_model_client";
import { getAiHeaders, getProviderOptions } from "@/ipc/utils/provider_options";
import { fastTextOutput } from "@/ipc/utils/stream_text_utils";
import type { SubagentPersona } from "@/ipc/types";
import { ischarehProEnabled } from "@/lib/schemas";
import { readSettings } from "@/main/settings";
import type { AgentContext } from "../tools/types";
import { runExploreCodeSubagent } from "../tools/explore_code_subagent";
import { type ReviewTarget } from "./review_target";
import {
  closeMutationActor,
  type ActivityHandle,
  type MutationActivityOwner,
} from "./mutation_activity_tracker";
import {
  parseReviewResult,
  STRUCTURED_REVIEW_INSTRUCTIONS,
} from "./review_result";
import {
  getThread,
  updateStatus,
  recordModelUsage,
  appendAssistantMessage,
  finishThread,
  buildModelHistory,
} from "./subagent_store";
import { cancelledThreadIds, abortControllers } from "./subagent_runtime";
import { watchEntitlement, schedulePendingFollowup } from "./subagent_queue";
import { assertPersonaEnabled, assertPro } from "./subagent_permissions";
import {
  prepareImplementerRunContext,
  syncRootImplementerProviderContext,
  managedSelectionForChat,
  reviewerSelectionForChat,
  personaModelSettings,
} from "./subagent_models";
import {
  buildExplorerFollowupAssignment,
  boundDurableReport,
  maxStepsFor,
  errorMessage,
  resolveSubagentSystemPrompt,
  prepareSubagentStepMessages,
} from "./subagent_policy";
import { buildCoordinatedReviewTarget } from "./subagent_review_target";
import { raceWithAbort } from "./subagent_abort";

export const SAFE_ABORT_DRAIN_MAX_WAIT_MS = 30 * 1000;

export async function runThread(
  threadId: string,
  appId: number,
  assignment: string,
  rootCtx: AgentContext,
  buildTools: (
    abortSignal: AbortSignal,
    contextOverrides?: Partial<AgentContext>,
  ) => ToolSet,
  scope: string[],
  mutationOwner?: MutationActivityOwner,
  runActivity?: ActivityHandle,
): Promise<void> {
  const thread = await getThread(threadId);
  if (cancelledThreadIds.delete(threadId)) return;
  const controller = new AbortController();
  let shouldContinue = false;
  abortControllers.set(threadId, {
    controller,
    actorRunId: mutationOwner?.actorRunId,
  });
  const entitlementWatcher = watchEntitlement(threadId, controller);
  const claimedExplorerMessageIds = new Set<number>();
  try {
    assertPersonaEnabled(
      thread.persona,
      rootCtx.canUseImplementerSubagent === true,
    );
    if (controller.signal.aborted || cancelledThreadIds.has(threadId)) return;
    if (!(await updateStatus(threadId, "running"))) return;
    const implementerRunContext =
      thread.persona === "implementer"
        ? await prepareImplementerRunContext(rootCtx)
        : {};
    syncRootImplementerProviderContext(
      rootCtx,
      implementerRunContext.rootContextOverrides,
    );
    const tools = buildTools(
      controller.signal,
      implementerRunContext.contextOverrides,
    );
    let usedExplorerFallback = false;
    let explorerAssignment = assignment;
    if (thread.persona === "explorer") {
      const messages = await db.query.agentMessages.findMany({
        where: eq(agentMessages.threadId, threadId),
        orderBy: [asc(agentMessages.sequence)],
      });
      const pendingRootMessages = messages.filter(
        (message) => message.role === "root" && !message.consumed,
      );
      for (const message of pendingRootMessages) {
        claimedExplorerMessageIds.add(message.id);
      }
      explorerAssignment = buildExplorerFollowupAssignment({
        originalAssignment: thread.assignment,
        currentAssignment: assignment,
        priorReport: messages
          .slice()
          .reverse()
          .find((message) => message.role === "assistant")?.content,
        rootMessages: pendingRootMessages.map((message) => message.content),
      });
    }
    const result =
      thread.persona === "explorer"
        ? {
            text: await runExploreCodeSubagent({
              args: { query: explorerAssignment, intent: "explain" },
              ctx: {
                ...rootCtx,
                mutationActivityOwner: mutationOwner,
                subagentThreadId: threadId,
                subagentPersona: "explorer",
                abortSignal: controller.signal,
              },
              tools,
              onUsage: (usage) => recordModelUsage(threadId, usage),
              onFinalized: ({ usedFallback }) => {
                usedExplorerFallback = usedFallback;
              },
            }),
            hitStepLimit: false,
          }
        : await runModel({
            threadId,
            appId,
            persona: thread.persona,
            assignment,
            tools,
            abortSignal: controller.signal,
            systemPromptOverride: implementerRunContext.systemPrompt,
            managedModelSelection: rootCtx.managedModelSelection,
          });
    const durableResult = boundDurableReport(result.text).trim();
    if (!durableResult) {
      throw new Error("Sub-agent finished without a report.");
    }
    if (claimedExplorerMessageIds.size > 0) {
      await db
        .update(agentMessages)
        .set({ consumed: true })
        .where(inArray(agentMessages.id, [...claimedExplorerMessageIds]));
    }
    await appendAssistantMessage(threadId, durableResult);
    await finishThread(
      threadId,
      result.hitStepLimit || usedExplorerFallback ? "partial" : "completed",
      { report: durableResult },
      result.hitStepLimit
        ? `Sub-agent stopped after ${maxStepsFor(thread.persona)} model steps.`
        : usedExplorerFallback
          ? "Explorer returned a deterministic report from observed evidence."
          : null,
    );
    shouldContinue = true;
  } catch (error) {
    if (controller.signal.aborted) return;
    await finishThread(
      threadId,
      ischarehProEnabled(readSettings()) ? "failed" : "entitlement_revoked",
      null,
      errorMessage(error),
    );
  } finally {
    clearInterval(entitlementWatcher);
    abortControllers.delete(threadId);
    cancelledThreadIds.delete(threadId);
    try {
      if (shouldContinue) await schedulePendingFollowup(threadId);
    } finally {
      if (mutationOwner) closeMutationActor(mutationOwner.actorRunId);
      runActivity?.settle();
    }
  }
}

export async function runReview(
  threadId: string,
  appId: number,
  appPath: string,
  target: ReviewTarget,
  followup?: string,
): Promise<void> {
  const thread = await getThread(threadId);
  const controller = new AbortController();
  let shouldContinue = false;
  abortControllers.set(threadId, { controller });
  const entitlementWatcher = watchEntitlement(threadId, controller);
  try {
    if (!(await updateStatus(threadId, "running"))) return;
    const reviewResult = await runModel({
      threadId,
      appId,
      persona: "reviewer",
      assignment: `Review this exact diff. ${STRUCTURED_REVIEW_INSTRUCTIONS}${followup ? `\n\nFollow-up request: ${followup}` : ""}\n\nFiles: ${target.files.join(", ")}\nExcluded: ${target.exclusions.join(", ") || "none"}\n\n${target.diff}`,
      tools: {},
      abortSignal: controller.signal,
    });
    const report = reviewResult.text;
    const parsed = parseReviewResult(report, target.files);
    const { target: currentTarget } = await buildCoordinatedReviewTarget({
      chatId: thread.chatId,
      baseCommit: target.baseCommit,
      targetCommit: target.targetCommit,
    });
    if (currentTarget.hash !== target.hash) {
      await appendAssistantMessage(threadId, boundDurableReport(report));
      await finishThread(
        threadId,
        "review_outdated",
        { ...parsed },
        "The review target changed while Reviewer was running.",
      );
      shouldContinue = true;
      return;
    }
    await appendAssistantMessage(threadId, boundDurableReport(report));
    await finishThread(
      threadId,
      parsed.status === "partial" ? "partial" : "completed",
      { ...parsed },
      parsed.parseError ?? null,
    );
    shouldContinue = true;
  } catch (error) {
    if (controller.signal.aborted) return;
    await finishThread(
      threadId,
      ischarehProEnabled(readSettings()) ? "failed" : "entitlement_revoked",
      null,
      errorMessage(error),
    );
  } finally {
    clearInterval(entitlementWatcher);
    abortControllers.delete(threadId);
    if (shouldContinue) await schedulePendingFollowup(threadId);
  }
}

export type RunModelParams = {
  threadId: string;
  appId: number;
  persona: SubagentPersona;
  assignment: string;
  tools: ToolSet;
  abortSignal: AbortSignal;
  systemPromptOverride?: string;
  managedModelSelection?: AgentContext["managedModelSelection"];
};

export async function runModel(
  params: RunModelParams,
): Promise<{ text: string; hitStepLimit: boolean }> {
  assertPro(params.persona);
  const claimedRootMessageIds = new Set<number>();
  const ownerChatId = (await getThread(params.threadId)).chatId;
  const managedModelSelection =
    params.persona === "reviewer"
      ? await reviewerSelectionForChat(ownerChatId)
      : (params.managedModelSelection ??
        (await managedSelectionForChat(ownerChatId)));
  const settings = personaModelSettings(params.persona, managedModelSelection);
  const history = await buildModelHistory(params.threadId, params.assignment);
  let reviewerOutputBudget: number | undefined;
  if (params.persona === "reviewer") {
    const { getReviewerOutputBudget } = await import("./reviewer_context");
    reviewerOutputBudget = await getReviewerOutputBudget(
      settings.selectedModel,
      history,
      params.abortSignal,
    );
    await db
      .update(agentThreads)
      .set({
        provider: settings.selectedModel.provider,
        model: settings.selectedModel.name,
        reasoningEffort: settings.selectedModel.effortLevel,
      })
      .where(eq(agentThreads.id, params.threadId));
    if (
      settings.selectedModel.provider === "codex-subscription" ||
      settings.selectedModel.provider === "claude-subscription"
    ) {
      const { runSubscriptionReview } = await import("./subscription_review");
      return runSubscriptionReview({
        selection: settings.selectedModel,
        history,
        signal: params.abortSignal,
      });
    }
  }
  const modelInfo = await getModelClient(
    settings.selectedModel,
    settings,
    settings.selectedModel,
  );
  const managedOwnerChatId =
    settings.selectedModel.provider === "chareh-managed"
      ? (await getThread(params.threadId)).chatId
      : undefined;
  let streamError: unknown;
  const result = streamText({
    ...(reviewerOutputBudget ? { maxOutputTokens: reviewerOutputBudget } : {}),
    output: fastTextOutput(),
    model: modelInfo.modelClient.model,
    headers: getAiHeaders({
      builtinProviderId: modelInfo.modelClient.builtinProviderId,
    }),
    providerOptions: getProviderOptions({
      charehAppId: params.appId,
      ...(managedOwnerChatId
        ? {
            charehRequestId: `subagent:${params.threadId}`,
            charehTracePurpose: "subagent",
            charehApprovalChatId: managedOwnerChatId,
          }
        : {}),
      charehDisableFiles: true,
      files: [],
      mentionedAppsCodebases: [],
      builtinProviderId: modelInfo.modelClient.builtinProviderId,
      reasoningEffortProviderId:
        modelInfo.modelClient.reasoningEffortProviderId,
      modelSelection: settings.selectedModel,
    }),
    system: resolveSubagentSystemPrompt(
      params.persona,
      params.systemPromptOverride,
    ),
    messages: history,
    tools: params.tools,
    prepareStep: async ({ messages: stepMessages }) => {
      assertPro(params.persona);
      const pending = await db.query.agentMessages.findMany({
        where: and(
          eq(agentMessages.threadId, params.threadId),
          eq(agentMessages.consumed, false),
          eq(agentMessages.role, "root"),
        ),
        orderBy: [asc(agentMessages.sequence)],
      });
      const newlyClaimed = pending.filter(
        (message) => !claimedRootMessageIds.has(message.id),
      );
      for (const message of newlyClaimed) {
        claimedRootMessageIds.add(message.id);
      }
      return {
        messages: projectToolEvidenceMessages(
          prepareSubagentStepMessages(
            stepMessages,
            newlyClaimed.map((message) => message.content),
          ),
          params.tools,
        ),
      };
    },
    onError: ({ error }) => {
      streamError ??= error;
    },
    stopWhen:
      settings.selectedModel.provider === "chareh-managed"
        ? () => false
        : stepCountIs(maxStepsFor(params.persona)),
    abortSignal: params.abortSignal,
  });
  // Race aggregation against the abort signal. Actor-scoped cancellation in
  // cancelSubagent closes the exact generation and waits for its tracked
  // mutation tokens without blocking unrelated turns.
  const [text, usage, steps] = await raceWithAbort(
    Promise.all([result.text, result.totalUsage, result.steps]),
    params.abortSignal,
  );
  if (streamError) throw streamError;
  if (claimedRootMessageIds.size > 0) {
    await db
      .update(agentMessages)
      .set({ consumed: true })
      .where(inArray(agentMessages.id, [...claimedRootMessageIds]));
  }
  await recordModelUsage(params.threadId, {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    toolCallCount: steps.reduce(
      (count, step) => count + step.toolCalls.length,
      0,
    ),
  });
  return {
    text,
    hitStepLimit:
      settings.selectedModel.provider !== "chareh-managed" &&
      steps.length >= maxStepsFor(params.persona),
  };
}
