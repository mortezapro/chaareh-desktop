import { apiBaseURL, apiFetch, validatedApiBase } from "@/main/api_config";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from "@ai-sdk/provider";
import {
  accountSessionToken,
  accountManagedIdentity,
} from "@/main/chareh_account_auth";
import { app } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { executionTrace, type TracePurpose } from "./execution_trace";
import { StreamCheckpoint } from "./stream_checkpoint";
import {
  getManagedBinding,
  managedTaskKey,
  updateManagedBinding,
} from "../services/managed_task_store";
import {
  activateTask,
  awaitTaskApproval,
  observeTask,
  taskCap,
  setTaskCap,
} from "../services/task_observations";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  confirmManagedAdmission,
  parseManagedAdmission,
  canUseManagedBudget,
  rememberManagedBudget,
} from "../services/managed_admission";
import { creditFunding } from "../services/credit_billing";
import { budgetMessages } from "@/lib/budget-messages";
import {
  MANAGED_FAST_MODEL_ID,
  isManagedModelId,
} from "@/shared/managed_models";

export const MANAGED_PROVIDER = "chareh-managed";
export const MANAGED_MODEL = "chareh/ai";
export const managedProvider = {
  id: MANAGED_PROVIDER,
  name: "Chareh AI",
  type: "cloud" as const,
  hasFreeTier: false,
};
export const managedCatalogModel = {
  apiName: MANAGED_MODEL,
  displayName: "چاره پرو · پیشرفته",
  description: "For complex features, architecture and deeper problem solving",
  type: "cloud" as const,
  maxOutputTokens: 131072,
  contextWindow: 1048576,
  effortSettings: { defaultEffortLevel: "max", possibleEffortLevels: ["max"] },
};
export const managedCatalogModels = [
  {
    ...managedCatalogModel,
    apiName: MANAGED_FAST_MODEL_ID,
    displayName: "چاره پرو · سریع",
    description: "Lower credit usage for everyday changes and focused tasks",
  },
  managedCatalogModel,
];

// The SDK wraps a stream-read failure in APICallError even after HTTP 200.
// Recover only our classified local error; never expose raw provider bodies.
export function managedStreamError(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 8 && current; depth++) {
    if (current instanceof charehError) return current;
    if (typeof current !== "object" || !("cause" in current)) break;
    current = current.cause;
  }
  return error;
}

function baseURL() {
  return process.env.chareh_AI_API_URL
    ? validatedApiBase(process.env.chareh_AI_API_URL)
    : app.isPackaged
      ? apiBaseURL()
      : "http://127.0.0.1:8081/v1";
}
export async function managedRequest(
  route: string,
  body?: object,
  method = body ? "POST" : "GET",
  signal?: AbortSignal,
  key?: string,
): Promise<Response> {
  const credential = await accountSessionToken();
  const result = await apiFetch(`${baseURL()}/ai${route}`, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${credential}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!result.ok) {
    const value = await result.json().catch(() => null);
    throw new charehError(
      budgetMessages[value?.error?.code] ||
        value?.error?.message ||
        "Managed AI is unavailable.",
      result.status === 401 || result.status === 403
        ? charehErrorKind.Auth
        : charehErrorKind.Validation,
    );
  }
  return result;
}
export async function managedJSON<T>(
  route: string,
  body?: object,
  method?: string,
): Promise<T> {
  // Reads and tool-result submission are replay-safe. The server deduplicates
  // results by run/call and payload hash; never retry arbitrary mutations.
  const retryable =
    (method ?? (body ? "POST" : "GET")) === "GET" ||
    (/^\/runs\/[^/]+\/tool-results$/.test(route) &&
      (method ?? "POST") === "POST");
  const key = body ? randomUUID() : undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await managedRequest(
        route,
        body,
        method,
        AbortSignal.timeout(30000),
        key,
      );
      return (response.status === 204 ? undefined : await response.json()) as T;
    } catch (error) {
      if (!retryable || attempt >= 2 || error instanceof charehError)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

type WireMessage = {
  role: string;
  content: string | { type: string; text?: string }[] | null;
  tool_call_id?: string;
  tool_calls?: unknown[];
  reasoning_content?: string;
};
type WireRequest = {
  messages: WireMessage[];
  tools?: {
    type: string;
    function: { name: string; description?: string; parameters: unknown };
  }[];
  max_tokens?: number;
  stream?: boolean;
  response_format?: { type: string };
};

/** Stable schema key order improves shared prefixes without reordering arrays
 * (required/enum/oneOf order may carry meaning). No IDs, tools or history are removed. */
function canonicalSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalSchema);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, canonicalSchema(entry)]),
    );
  }
  return value;
}
type CloudRun = {
  id: string;
  conversationId: string;
  status: string;
  errorCode?: string;
  lastEventId?: number;
  step?: number;
};
function text(message: WireMessage) {
  if (typeof message.content === "string") return message.content;
  if (!message.content) return "";
  if (message.content.some((part) => part.type !== "text"))
    throw new charehError(
      "هوش مصنوعی چاره does not support images or attachments. Choose a vision-capable provider.",
      charehErrorKind.Validation,
    );
  return message.content.map((part) => part.text || "").join("\n");
}

/** Adapts the native AI SDK tool loop to durable central runs. The server owns
 * the durable transcript and tool reasoning; each call also carries the SDK's
 * prepared model view, including compaction and ephemeral injected context. */
export function createManagedModel(modelId = MANAGED_MODEL): LanguageModelV3 {
  if (!isManagedModelId(modelId)) {
    throw new charehError(
      "Unknown Chareh Pro mode.",
      charehErrorKind.Validation,
    );
  }
  const fallbackRequestId = randomUUID();
  let fastModeConfirmed = false;
  const modelFor = (options: LanguageModelV3CallOptions) => {
    const metadata = options.providerOptions?.charehManaged as
      | {
          chatId?: number;
          requestId?: string;
          approvalChatId?: number;
          tracePurpose?: TracePurpose;
        }
      | undefined;
    const suppliedRequestId =
      metadata?.requestId || options.headers?.["x-chareh-internal-request-id"];
    let requestId =
      suppliedRequestId && suppliedRequestId !== "[no-request-id]"
        ? suppliedRequestId
        : fallbackRequestId;
    const transport: typeof fetch = async (_input, init) => {
      if (modelId === MANAGED_FAST_MODEL_ID && !fastModeConfirmed) {
        const availability = await managedJSON<{
          models: { id: string }[];
          generationEnabled: boolean;
        }>("/models");
        if (
          !availability.generationEnabled ||
          !availability.models.some((model) => model.id === modelId)
        ) {
          throw new charehError(
            "سطح سریع چاره پرو در این سرویس فعال نشده است. سطح پیشرفته را انتخاب کنید.",
            charehErrorKind.Precondition,
          );
        }
        fastModeConfirmed = true;
      }
      const body = JSON.parse(String(init?.body)) as WireRequest;
      body.tools = body.tools
        ?.map((tool) => ({
          ...tool,
          function: {
            ...tool.function,
            parameters: canonicalSchema(tool.function.parameters),
          },
        }))
        .sort((a, b) =>
          a.function.name < b.function.name
            ? -1
            : a.function.name > b.function.name
              ? 1
              : 0,
        );
      const modelMessages = body.messages.map((message) => ({
        ...message,
        content: text(message),
      }));
      const accountKey = await accountManagedIdentity();
      const localKey = await managedTaskKey(metadata?.chatId ?? requestId);
      const ownerChatId = metadata?.approvalChatId ?? metadata?.chatId;
      const observationKey = ownerChatId
        ? await managedTaskKey(ownerChatId)
        : localKey;
      let binding = await getManagedBinding(localKey);
      const recovering = binding?.recover === true;
      const incomingRequestId = requestId;
      if (
        (recovering || binding?.resumeRequestId === incomingRequestId) &&
        binding?.requestId
      )
        requestId = binding.requestId;
      const inputHash = createHash("sha256")
        .update(JSON.stringify({ model: modelId, messages: modelMessages }))
        .digest("hex");
      if (!binding) {
        const created = await managedJSON<{ id: string }>("/conversations", {
          title:
            body.messages
              .filter((message) => message.role === "user")
              .map(text)
              .at(-1)
              ?.slice(0, 80) || "Desktop conversation",
        });
        binding = { conversationId: created.id, ownerChatId };
        await updateManagedBinding(localKey, () => binding!);
      }
      const previousRun = binding.runId
        ? await managedJSON<CloudRun>(`/runs/${binding.runId}`)
        : null;
      let run = binding.requestId === requestId ? previousRun : null;
      if (
        !run &&
        previousRun &&
        [
          "queued",
          "running",
          "awaiting_tool_results",
          "budget_paused",
        ].includes(previousRun.status)
      )
        throw new charehError(
          "This chat has an unfinished task. Resume or stop it in this chat before sending a new request.",
          charehErrorKind.Precondition,
        );
      // A root turn can make a new synthesis/todo pass after finishing its
      // first run. Only a different model view starts a new paid run; retries
      // of the same view replay the durable result.
      if (
        !recovering &&
        run &&
        [
          "completed",
          "incomplete",
          "failed",
          "interrupted",
          "cancelled",
        ].includes(run.status) &&
        binding.inputHash &&
        binding.inputHash !== inputHash
      )
        run = null;
      let startAfter = "";
      if (run?.status === "awaiting_tool_results") {
        startAfter = String(run.lastEventId || 0);
        let lastAssistant = -1;
        body.messages.forEach((message, index) => {
          if (message.role === "assistant") lastAssistant = index;
        });
        const results = recovering
          ? []
          : body.messages
              .slice(lastAssistant + 1)
              .filter((message) => message.role === "tool")
              .map((message) => ({
                role: "tool",
                content: text(message),
                tool_call_id: message.tool_call_id,
              }));
        if (!results.length) {
          // After a crash, replay the pending assistant tool batch. The local
          // journal returns confirmed results and refuses uncertain mutations.
          // Replay starts at the durable step boundary, never halfway through
          // fragmented JSON tool arguments.
          startAfter = binding.stepStart || "";
        } else {
          const stepStart = startAfter;
          await managedJSON(`/runs/${run.id}/tool-results`, {
            results,
            modelMessages,
            tools: body.tools?.map((tool) => ({
              type: "function",
              function: {
                name: tool.function.name,
                description: tool.function.description,
                parameters: tool.function.parameters,
              },
            })),
          });
          await updateManagedBinding(localKey, (current) => ({
            ...current!,
            stepStart,
            inputHash,
            settled: false,
            tools: {},
          }));
        }
      } else if (!run) {
        const pendingStart =
          binding.pendingStart &&
          (recovering || binding.requestId === requestId)
            ? binding.pendingStart
            : undefined;
        const history = await managedJSON<{
          conversation: { version: number };
        }>(`/conversations/${binding.conversationId}/messages`);
        const content = body.messages
          .filter((message) => message.role === "user")
          .map(text)
          .at(-1);
        if (!content)
          throw new charehError(
            "A user message is required for managed AI.",
            charehErrorKind.Validation,
          );
        const promptHash = createHash("sha256").update(content).digest("hex");
        const parentBinding =
          observationKey !== localKey
            ? await getManagedBinding(observationKey)
            : null;
        const taskId =
          parentBinding?.budgetTaskId ??
          (recovering ||
          binding.budgetRequestId === requestId ||
          binding.budgetContinuation ||
          binding.budgetPromptHash === promptHash
            ? binding.budgetTaskId
            : undefined) ??
          randomUUID();
        binding = {
          ...binding,
          budgetTaskId: taskId,
          budgetPromptHash: promptHash,
          budgetRequestId: requestId,
          budgetContinuation: false,
        };
        await updateManagedBinding(localKey, () => binding!);
        let selectedFunding = {
          ...(await creditFunding()),
          ...(taskCap(observationKey)
            ? {
                maxSpendMicrocredits: taskCap(observationKey)!,
                customSpendingCap: true,
              }
            : {}),
        };
        let startInput = pendingStart ?? {
          streamProtocol: "checkpoint_v1",
          trace: executionTrace({
            account: accountKey,
            requestId,
            rootRequestId:
              metadata?.tracePurpose === "compaction"
                ? requestId
                : parentBinding?.requestId,
            purpose:
              metadata?.tracePurpose ??
              (metadata?.approvalChatId &&
              metadata?.chatId &&
              metadata.approvalChatId !== metadata.chatId
                ? "subagent"
                : "main"),
            clientVersion: app.getVersion?.() ?? "unknown",
            contextMode: process.env.CHAREH_MANAGED_CONTEXT_MODE,
            contextStage: process.env.CHAREH_MANAGED_CONTEXT_STAGE,
          }),
          model: modelId,
          taskId,
          content,
          modelMessages,
          ...selectedFunding,
          expectedVersion: history.conversation.version,
          maxTokens: Math.min(body.max_tokens || 131072, 393216),
          tools: body.tools?.map((tool) => ({
            type: "function",
            function: {
              name: tool.function.name,
              description: tool.function.description,
              parameters: tool.function.parameters,
            },
          })),
          json: body.response_format?.type === "json_object",
        };
        if (!pendingStart) {
          // A budget revision ends this approval, then fetches a new quote for
          // the same prepared payload. It never starts or approves a run.
          try {
            while (true) {
              observeTask(observationKey, "preparing");
              const preview = parseManagedAdmission(
                await managedJSON("/preview", {
                  conversationId: binding.conversationId,
                  start: startInput,
                }),
              );
              const automatic = canUseManagedBudget(preview, observationKey);
              const revision = automatic
                ? undefined
                : ownerChatId
                  ? await awaitTaskApproval(
                      observationKey,
                      preview,
                      options.abortSignal,
                    )
                  : await confirmManagedAdmission(preview);
              if (options.abortSignal?.aborted)
                throw new charehError(
                  "Run cancelled.",
                  charehErrorKind.UserCancelled,
                );
              const freshFunding = {
                ...(await creditFunding()),
                ...(taskCap(observationKey)
                  ? {
                      maxSpendMicrocredits: taskCap(observationKey)!,
                      customSpendingCap: true,
                    }
                  : {}),
              };
              if (
                accountKey !== (await accountManagedIdentity()) ||
                JSON.stringify(selectedFunding) !== JSON.stringify(freshFunding)
              )
                throw new charehError(
                  "Funding changed; preview the request again.",
                  charehErrorKind.Conflict,
                );
              if (!revision) {
                if (!automatic) rememberManagedBudget(observationKey, preview);
                break;
              }
              setTaskCap(observationKey, revision.cap);
              selectedFunding = {
                ...selectedFunding,
                maxSpendMicrocredits: revision.cap,
                customSpendingCap: true,
              };
              startInput = {
                ...startInput,
                maxSpendMicrocredits: revision.cap,
                customSpendingCap: true,
              };
            }
          } catch (error) {
            observeTask(observationKey, "interrupted", {
              error:
                error instanceof charehError &&
                error.kind === charehErrorKind.UserCancelled
                  ? "cost_review_cancelled"
                  : "cost_preview_failed",
            });
            throw error;
          }
        }
        const startKey = pendingStart
          ? binding.startKey!
          : `${binding.conversationId}:${requestId}:${inputHash}`;
        // Persist the exact approved payload before the POST. If its response
        // is lost, recovery resubmits this same idempotency key and payload.
        binding = {
          ...binding,
          ownerChatId,
          runId: undefined,
          requestId,
          pendingStart: startInput,
          startKey,
          inputHash: pendingStart ? binding.inputHash : inputHash,
          settled: false,
        };
        await updateManagedBinding(localKey, () => binding!);
        const response = await managedRequest(
          `/conversations/${binding.conversationId}/runs`,
          startInput,
          "POST",
          options.abortSignal,
          startKey,
        );
        run = (await response.json()) as CloudRun;
        binding = {
          ...binding,
          runId: run.id,
          requestId,
          pendingStart: undefined,
          stepStart: "",
          lastEvent: "",
          tools: {},
          settled: false,
          recover: false,
          resumeRequestId: recovering ? incomingRequestId : undefined,
        };
        await updateManagedBinding(localKey, () => binding!);
      }
      const selectedRun = run;
      if (!selectedRun) throw new Error("Managed run was not created.");
      if (recovering)
        await updateManagedBinding(localKey, (current) => ({
          ...current!,
          recover: false,
          resumeRequestId: incomingRequestId,
        }));
      if (!startAfter) startAfter = binding.stepStart || "";
      const deactivate = activateTask(observationKey);
      observeTask(
        observationKey,
        selectedRun.status === "budget_paused" ? "budget_paused" : "queued",
      );
      const abort = () => {
        void (async () => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await managedJSON(`/runs/${selectedRun.id}/cancel`, {});
              return;
            } catch {
              if (attempt < 2)
                await new Promise((resolve) => setTimeout(resolve, 200));
              else
                observeTask(observationKey, "interrupted", {
                  error: "ارسال فرمان توقف به سرور ناموفق بود.",
                });
            }
          }
        })();
      };
      options.abortSignal?.addEventListener("abort", abort, { once: true });
      const encoder = new TextEncoder();
      let finalUsage: Record<string, unknown> | undefined;
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let usage: Record<string, unknown> | undefined;
          const settledUsageEvents = new Set<string>();
          const checkpoint = new StreamCheckpoint();
          let sawText = false;
          let after = startAfter;
          let emitted = false;
          let replayingOlderStep =
            recovering && !binding.stepStart && (selectedRun.step ?? 1) > 1;
          const chunk = (
            delta: unknown,
            finish: string | null = null,
            used?: unknown,
          ) => {
            emitted = true;
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ id: selectedRun.id, object: "chat.completion.chunk", model: modelId, created: Math.floor(Date.now() / 1000), choices: [{ index: 0, delta, finish_reason: finish }], ...(used ? { usage: used } : {}) })}\n\n`,
              ),
            );
          };
          try {
            for (let attempt = 0; attempt < 8; attempt++) {
              try {
                if (attempt > 0) observeTask(observationKey, "reconnecting");
                const response = await managedRequest(
                  `/runs/${selectedRun.id}/events${after ? `?after=${after}` : ""}`,
                  undefined,
                  "GET",
                  options.abortSignal,
                );
                if (!response.body) throw new Error("Missing managed stream.");
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = "";
                let finished = false;
                try {
                  for (;;) {
                    const next = await reader.read();
                    if (next.done) break;
                    buffer += decoder.decode(next.value, { stream: true });
                    let boundary: number;
                    while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                      const frame = buffer.slice(0, boundary);
                      buffer = buffer.slice(boundary + 2);
                      const event = frame
                        .split("\n")
                        .find((line) => line.startsWith("event:"))
                        ?.slice(6)
                        .trim();
                      const raw = frame
                        .split("\n")
                        .filter((line) => line.startsWith("data:"))
                        .map((line) => line.slice(5).trim())
                        .join("\n");
                      const sequence = frame
                        .split("\n")
                        .find((line) => line.startsWith("id:"))
                        ?.slice(3)
                        .trim();
                      if (!event || !raw) continue;
                      if (
                        sequence &&
                        after &&
                        /^\d+$/.test(sequence) &&
                        /^\d+$/.test(after) &&
                        BigInt(sequence) <= BigInt(after)
                      )
                        continue;
                      const data = JSON.parse(raw);
                      if (sequence) after = sequence;
                      if (replayingOlderStep) {
                        if (
                          event === "step.started" &&
                          data.step === selectedRun.step
                        )
                          replayingOlderStep = false;
                        else continue;
                      }
                      if (event === "step.started") {
                        checkpoint.reset();
                        observeTask(observationKey, "generating");
                      }
                      checkpoint.observe(event, data);
                      if (event === "text.delta") {
                        sawText = true;
                        chunk({ content: data.text });
                      } else if (event === "reasoning.delta")
                        chunk({ reasoning_content: data.text });
                      else if (event === "tool_call.delta")
                        chunk({
                          tool_calls: [
                            {
                              index: data.index,
                              ...(data.callId
                                ? { id: data.callId, type: "function" }
                                : {}),
                              function: {
                                ...(data.name ? { name: data.name } : {}),
                                arguments: data.text || "",
                              },
                            },
                          ],
                        });
                      else if (
                        event === "run.budget_paused" ||
                        (event === "run.state" &&
                          data.status === "budget_paused")
                      ) {
                        observeTask(observationKey, "budget_paused");
                        {
                          const latest = await managedJSON<CloudRun>(
                            `/runs/${selectedRun.id}`,
                          );
                          if (latest.status !== "budget_paused") continue;
                          await updateManagedBinding(localKey, (current) => ({
                            ...current!,
                            lastEvent: after,
                          }));
                          throw new charehError(
                            budgetMessages.task_budget_limit,
                            charehErrorKind.Precondition,
                          );
                        }
                      } else if (event === "usage.settled") {
                        if (sequence && settledUsageEvents.has(sequence))
                          continue;
                        if (sequence) settledUsageEvents.add(sequence);
                        const previousDetails =
                          usage?.completion_tokens_details as
                            | { reasoning_tokens?: number }
                            | undefined;
                        usage = {
                          prompt_tokens:
                            Number(usage?.prompt_tokens ?? 0) +
                            (data.prompt_tokens ?? 0),
                          completion_tokens:
                            Number(usage?.completion_tokens ?? 0) +
                            (data.completion_tokens ?? 0),
                          prompt_cache_hit_tokens:
                            Number(usage?.prompt_cache_hit_tokens ?? 0) +
                            (data.prompt_cache_hit_tokens ?? 0),
                          prompt_cache_miss_tokens:
                            Number(usage?.prompt_cache_miss_tokens ?? 0) +
                            (data.prompt_cache_miss_tokens ?? 0),
                          completion_tokens_details: {
                            reasoning_tokens:
                              (previousDetails?.reasoning_tokens ?? 0) +
                              (data.completion_tokens_details
                                ?.reasoning_tokens ?? 0),
                          },
                        };
                        finalUsage = usage;
                      } else if (
                        [
                          "run.completed",
                          "run.incomplete",
                          "run.awaiting_tool_results",
                        ].includes(event)
                      ) {
                        if (data.checkpoint === true && data.message) {
                          for (const delta of checkpoint.reconcile(
                            data.message,
                          ))
                            chunk(delta);
                        }
                        chunk(
                          {},
                          event === "run.awaiting_tool_results"
                            ? "tool_calls"
                            : event === "run.incomplete"
                              ? "length"
                              : "stop",
                          usage,
                        );
                        if (event === "run.incomplete")
                          throw new charehError(
                            "پاسخ به سقف توکن خروجی رسید. برای ادامه دوباره درخواست بدهید.",
                            charehErrorKind.Precondition,
                          );
                        finished = true;
                        await updateManagedBinding(localKey, (current) => ({
                          ...current!,
                          lastEvent: after,
                        }));
                        if (event !== "run.awaiting_tool_results")
                          observeTask(observationKey, "finished");
                      } else if (
                        event === "run.failed" ||
                        event === "run.cancelled" ||
                        event === "run.interrupted" ||
                        (event === "run.state" &&
                          ["failed", "interrupted", "cancelled"].includes(
                            data.status,
                          ))
                      ) {
                        const latest =
                          !data.code && !data.errorCode
                            ? await managedJSON<CloudRun>(
                                `/runs/${selectedRun.id}`,
                              )
                            : null;
                        const failureCode =
                          data.code ||
                          data.errorCode ||
                          latest?.errorCode ||
                          (data.status === "cancelled" ||
                          event === "run.cancelled"
                            ? "run_cancelled"
                            : "run_interrupted");
                        throw new charehError(
                          budgetMessages[failureCode] || failureCode,
                          budgetMessages[failureCode]
                            ? charehErrorKind.Precondition
                            : charehErrorKind.External,
                        );
                      } else if (
                        event === "run.state" &&
                        !emitted &&
                        [
                          "completed",
                          "incomplete",
                          "awaiting_tool_results",
                        ].includes(data.status)
                      ) {
                        const history = await managedJSON<{
                          messages: { message: unknown }[];
                        }>(
                          `/conversations/${selectedRun.conversationId}/messages`,
                        );
                        const last = history.messages.at(-1)?.message;
                        if (last)
                          chunk(
                            last,
                            data.status === "awaiting_tool_results"
                              ? "tool_calls"
                              : data.status === "incomplete"
                                ? "length"
                                : "stop",
                            usage,
                          );
                        finished = true;
                        await updateManagedBinding(localKey, (current) => ({
                          ...current!,
                          lastEvent: after,
                        }));
                      }
                    }
                    if (finished) break;
                  }
                } finally {
                  await reader.cancel().catch(() => {});
                }
                if (finished) {
                  controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                  controller.close();
                  return;
                }
                if (sawText && attempt === 7)
                  throw new Error(
                    "The connection was interrupted. Resume this task in this chat.",
                  );
              } catch (error) {
                if (
                  options.abortSignal?.aborted ||
                  attempt === 7 ||
                  error instanceof charehError
                )
                  throw error;
                // Reconnect only the event subscription. Never replay a paid
                // provider request or an accepted local tool operation.
                observeTask(observationKey, "reconnecting");
                await new Promise<void>((resolve) => {
                  const done = () => {
                    clearTimeout(timer);
                    options.abortSignal?.removeEventListener("abort", done);
                    resolve();
                  };
                  const timer = setTimeout(
                    done,
                    Math.min(500 * 2 ** attempt, 5000),
                  );
                  options.abortSignal?.addEventListener("abort", done, {
                    once: true,
                  });
                  if (options.abortSignal?.aborted) done();
                });
              }
            }
            throw new Error("The managed stream could not be recovered.");
          } catch (error) {
            observeTask(
              observationKey,
              error instanceof Error &&
                error.message === budgetMessages.task_budget_limit
                ? "budget_paused"
                : "interrupted",
              {
                error: error instanceof Error ? error.message : String(error),
              },
            );
            controller.error(error);
          } finally {
            deactivate();
            options.abortSignal?.removeEventListener("abort", abort);
          }
        },
      });
      if (body.stream)
        return new Response(stream, {
          headers: { "Content-Type": "text/event-stream" },
        });
      // The SDK's non-streaming path shares the durable run and final history.
      await new Response(stream).text();
      const history = await managedJSON<{ messages: { message: unknown }[] }>(
        `/conversations/${selectedRun.conversationId}/messages`,
      );
      return Response.json({
        id: selectedRun.id,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: modelId,
        choices: [
          {
            index: 0,
            message: history.messages.at(-1)?.message,
            finish_reason: "stop",
          },
        ],
        usage: finalUsage,
      });
    };
    return createOpenAICompatible({
      name: MANAGED_PROVIDER,
      baseURL: "https://managed.invalid",
      apiKey: "server-managed",
      fetch: transport,
    })(modelId);
  };
  return {
    specificationVersion: "v3",
    provider: MANAGED_PROVIDER,
    modelId,
    supportedUrls: {},
    doStream: async (options) => {
      const result = await modelFor(options).doStream(options);
      const reader = result.stream.getReader();
      return {
        ...result,
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          async pull(controller) {
            try {
              const next = await reader.read();
              if (next.done) controller.close();
              else
                controller.enqueue(
                  next.value.type === "error"
                    ? {
                        ...next.value,
                        error: managedStreamError(next.value.error),
                      }
                    : next.value,
                );
            } catch (error) {
              controller.error(managedStreamError(error));
            }
          },
          cancel: (reason) => reader.cancel(reason),
        }),
      };
    },
    doGenerate: async (options) => {
      try {
        return await modelFor(options).doGenerate(options);
      } catch (error) {
        throw managedStreamError(error);
      }
    },
  };
}
