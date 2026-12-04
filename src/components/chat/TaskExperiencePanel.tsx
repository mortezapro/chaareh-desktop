import faErrors from "@/i18n/locales/fa/errors.json";
import { useState } from "react";
import { parseCreditInput } from "@/lib/credit-input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { taskExperienceClient } from "@/ipc/types/task_experience";
import { creditText } from "@/ipc/types/credits";
import { Button } from "@/components/ui/button";
import { useStreamChat } from "@/hooks/useStreamChat";
import { ChevronDown, RefreshCw, Play } from "lucide-react";
import { TaskCostReview } from "./TaskCostReview";

export function TaskExperiencePanel({
  chatId,
  isStreaming,
  onRetry,
  retryPending,
}: {
  chatId: number;
  isStreaming: boolean;
  onRetry?: () => void;
  retryPending?: boolean;
}) {
  // Keying by chat prevents drafts or mutation errors leaking across tabs.
  return (
    <TaskPanel
      key={chatId}
      chatId={chatId}
      isStreaming={isStreaming}
      onRetry={onRetry}
      retryPending={retryPending}
    />
  );
}
function TaskPanel({
  chatId,
  isStreaming,
  onRetry,
  retryPending,
}: {
  chatId: number;
  isStreaming: boolean;
  onRetry?: () => void;
  retryPending?: boolean;
}) {
  const { t, i18n } = useTranslation("chat", { lng: "fa" });
  const cache = useQueryClient();
  const { streamMessage } = useStreamChat();
  const [cap, setCap] = useState("");
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const snapshot = useQuery({
    queryKey: ["task-experience", chatId],
    queryFn: () => taskExperienceClient.snapshot({ chatId }),
    refetchInterval: isStreaming ? 1000 : 5000,
    retry: false,
    gcTime: 0,
  });
  const memory = useQuery({
    queryKey: ["project-memory", chatId],
    queryFn: () => taskExperienceClient.memory({ chatId }),
    enabled: memoryOpen,
    refetchInterval: memoryOpen && isStreaming ? 3000 : false,
    gcTime: 0,
  });
  const action = useMutation({
    mutationFn: async (perform: () => Promise<unknown>) => {
      await perform();
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["task-experience", chatId] });
      await cache.invalidateQueries({ queryKey: ["project-memory", chatId] });
    },
  });
  const data = snapshot.isError ? undefined : snapshot.data;
  const run = data?.run;
  const relatedRuns = data?.relatedRuns ?? [];
  const unknownSteps = [
    ...new Map(
      [...(run ? [run] : []), ...relatedRuns].map((entry) => [entry.id, entry]),
    ).values(),
  ].reduce((sum, entry) => sum + (entry.accounting?.unknownSteps ?? 0), 0);
  const billingRun =
    relatedRuns.find((entry) => entry.status === "budget_paused") ?? run;
  const approval = data?.approval;
  const phase = approval
    ? "approval"
    : billingRun?.status === "budget_paused"
      ? "budget_paused"
      : data?.observation?.phase;
  const activeRun =
    billingRun &&
    ["queued", "running", "awaiting_tool_results", "budget_paused"].includes(
      billingRun.status,
    );
  const canResume =
    !isStreaming &&
    (billingRun?.errorCode === "task_budget_limit" ||
      data?.pendingStart ||
      data?.recoverable ||
      data?.observation?.phase === "stalled" ||
      (run && ["failed", "interrupted", "incomplete"].includes(run.status)));
  const amount = (value: string | null | undefined) =>
    value == null ? t("taskExperience.unknown") : creditText(value);
  const microcap = () => {
    const parsed = parseCreditInput(cap);
    if (!parsed) throw new Error(t("taskExperience.reviewCapInvalid"));
    return parsed;
  };
  const resumeTask = () =>
    action.mutate(async () => {
      if (billingRun?.errorCode === "task_budget_limit") {
        await taskExperienceClient.extendTokenBudget({
          chatId,
          runId: billingRun.id,
          idempotencyKey: `token-budget:${billingRun.id}:${billingRun.lastEventId ?? 0}`,
        });
      }
      if (data?.recoverable || data?.pendingStart)
        await taskExperienceClient.recover({ chatId, runId: run?.id });
      const accepted = await streamMessage({
        chatId,
        prompt: t("taskExperience.resumePrompt"),
        onAcceptanceError: () => {
          void taskExperienceClient.cancelRecovery({ chatId });
        },
        onAcceptanceRejected: () => {
          void taskExperienceClient.cancelRecovery({ chatId });
        },
      });
      if (!accepted) await taskExperienceClient.cancelRecovery({ chatId });
    });
  return (
    <section
      aria-label={t("taskExperience.title")}
      className="mb-2 text-xs text-muted-foreground"
    >
      <div className="flex min-h-8 items-center justify-between gap-2 px-1 py-1">
        <button
          type="button"
          aria-label={t("taskExperience.title")}
          aria-expanded={expanded}
          aria-controls={`task-details-${chatId}`}
          className="flex min-w-24 flex-1 items-center gap-2 text-start"
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={expanded ? "rotate-180" : ""}
          />
          <span role="status" aria-live="polite" className="truncate">
            {phase
              ? data?.observation?.error === "cost_review_cancelled"
                ? t("taskExperience.reviewCancelled")
                : data?.observation?.error === "cost_preview_failed"
                  ? t("taskExperience.estimateFailed")
                  : t(`taskExperience.phases.${phase}`)
              : t("taskExperience.ready")}
            {!!data?.observation?.completedTools && (
              <>
                {" "}
                ·{" "}
                {t("taskExperience.operations", {
                  count: data.observation.completedTools,
                })}
              </>
            )}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          {canResume && (
            <Button
              size="sm"
              variant="ghost"
              disabled={
                action.isPending ||
                retryPending ||
                (run?.status === "budget_paused" &&
                  run.errorCode !== "task_budget_limit")
              }
              aria-label={t("taskExperience.resume")}
              title={t("taskExperience.resume")}
              className="size-8 p-0 rounded-lg"
              onClick={resumeTask}
            >
              <Play size={14} aria-hidden="true" />
            </Button>
          )}
          {onRetry && !isStreaming && (
            <Button
              size="sm"
              variant="ghost"
              disabled={action.isPending || retryPending}
              aria-label={t("taskExperience.retryStatus")}
              title={t("taskExperience.retryStatus")}
              className="size-8 p-0 rounded-lg"
              onClick={onRetry}
            >
              <RefreshCw size={12} aria-hidden="true" />
            </Button>
          )}
        </div>
        {approval && !expanded && (
          <Button size="sm" variant="ghost" onClick={() => setExpanded(true)}>
            {t("taskExperience.costReviewTitle")}
          </Button>
        )}
      </div>
      {data?.observation?.error &&
        ["interrupted", "budget_paused"].includes(phase ?? "") && (
          <p role="alert" className="px-1 py-2 text-destructive break-words">
            {data.observation.error}
          </p>
        )}
      {!!unknownSteps && (
        <p
          role="status"
          className="px-3 pb-2 text-xs text-amber-700 dark:text-amber-400"
        >
          مصرف {unknownSteps.toLocaleString("fa-IR")} مرحله هنوز تأیید نشده است؛
          مصرف نامشخص، صفر محسوب نمی‌شود.
        </p>
      )}
      {expanded && (
        <div
          id={`task-details-${chatId}`}
          className="space-y-2 border-t p-3 text-sm"
        >
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={memoryOpen}
            onClick={() => setMemoryOpen(!memoryOpen)}
          >
            {t("taskExperience.memory")}
          </Button>
          {data?.observation?.updatedAt && (
            <p className="text-xs text-muted-foreground">
              {t("taskExperience.lastConfirmed")}{" "}
              {new Date(data.observation.updatedAt).toLocaleTimeString(
                i18n.language,
              )}
            </p>
          )}
          {(snapshot.error || action.error) && (
            <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3">
              <p role="alert">{faErrors.chat.generic}</p>
              {snapshot.isError && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={snapshot.isFetching}
                  onClick={() => void snapshot.refetch()}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {t("taskExperience.retryStatus")}
                </Button>
              )}
            </div>
          )}
          {data?.tokenBudget && (
            <p role="status">
              {t("taskExperience.tokenBudgetUsage", {
                calls: data.tokenBudget.calls,
                callLimit: data.tokenBudget.callLimit || "∞",
                input: data.tokenBudget.inputTokens,
                inputLimit: data.tokenBudget.inputLimit || "∞",
                output: data.tokenBudget.outputTokens,
                outputLimit: data.tokenBudget.outputLimit || "∞",
                reservedInput: data.tokenBudget.reservedInputTokens,
                reservedOutput: data.tokenBudget.reservedOutputTokens,
              })}
            </p>
          )}
          {billingRun?.accounting && (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>
                مصرف قطعی ورودی:{" "}
                {billingRun.accounting.confirmedInputTokens.toLocaleString(
                  "fa-IR",
                )}{" "}
                توکن · خروجی:{" "}
                {billingRun.accounting.confirmedOutputTokens.toLocaleString(
                  "fa-IR",
                )}{" "}
                توکن
              </p>
              <p>
                رزرو فعال:{" "}
                {billingRun.accounting.activeReservations.toLocaleString(
                  "fa-IR",
                )}{" "}
                مرحله · مصرف نامشخص:{" "}
                {billingRun.accounting.unknownSteps.toLocaleString("fa-IR")}{" "}
                مرحله
              </p>
              {!!billingRun.accounting.unknownReleasedSteps && (
                <p>
                  رزرو مرحله‌های نامشخص آزاد شده است؛ این به معنی رایگان‌بودن
                  درخواست نیست.
                </p>
              )}
            </div>
          )}
          {isStreaming &&
            !approval &&
            !activeRun &&
            !snapshot.isError &&
            (!phase || phase === "preparing" || phase === "approval") && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <p className="text-muted-foreground">
                  {t("taskExperience.preparingCost")}
                </p>
              </div>
            )}
          {!approval &&
            data?.observation?.error === "cost_review_cancelled" && (
              <p
                role="status"
                className="rounded-xl bg-muted/50 p-3 text-xs leading-relaxed"
              >
                {t("taskExperience.cancelledHelp")}
              </p>
            )}
          {!approval && data?.observation?.error === "cost_preview_failed" && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs leading-relaxed"
            >
              {t("taskExperience.estimateFailedHelp")}
            </p>
          )}
          {data?.observation?.error === "strategy_change" && (
            <p>{t("taskExperience.strategyChange")}</p>
          )}
          {data?.observation?.error === "uncertain_tool" && (
            <p role="alert">{t("taskExperience.uncertainTool")}</p>
          )}
          {!isStreaming && !approval && !activeRun && (
            <p className="text-xs text-muted-foreground">
              {t("taskExperience.reviewBeforeSend")}
            </p>
          )}
          {approval && (
            <TaskCostReview
              key={approval.id}
              preview={approval.preview}
              expiresAt={approval.expiresAt}
              onDecision={async (decision) => {
                if (decision.type === "revise")
                  await taskExperienceClient.reestimate({
                    chatId,
                    approvalId: approval.id,
                    cap: decision.cap,
                  });
                else
                  await taskExperienceClient.approve({
                    chatId,
                    approvalId: approval.id,
                    approved: decision.type === "approve",
                  });
                await cache.invalidateQueries({
                  queryKey: ["task-experience", chatId],
                });
              }}
            />
          )}
          {billingRun?.status === "budget_paused" && (
            <p role="status">
              {t("taskExperience.budgetHelp")}
              {billingRun.resumeBefore && (
                <>
                  {" "}
                  {new Date(billingRun.resumeBefore).toLocaleString(
                    i18n.language,
                  )}
                </>
              )}
            </p>
          )}
          {!approval &&
            (!isStreaming || billingRun?.status === "budget_paused") && (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  action.mutate(async () => {
                    const value = microcap();
                    if (activeRun && billingRun)
                      await taskExperienceClient.increaseCap({
                        chatId,
                        runId: billingRun.id,
                        cap: value,
                        idempotencyKey: crypto.randomUUID(),
                      });
                    else
                      await taskExperienceClient.setCap({ chatId, cap: value });
                    setCap("");
                  });
                }}
              >
                <label>
                  {t("taskExperience.cap")}{" "}
                  <input
                    aria-label={t("taskExperience.cap")}
                    className="w-24 rounded border bg-background px-2 py-1"
                    inputMode="numeric"
                    value={cap}
                    placeholder={data?.cap === "0" ? "∞" : amount(data?.cap)}
                    onChange={(event) => setCap(event.target.value)}
                  />
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!cap || action.isPending}
                >
                  {activeRun
                    ? t("taskExperience.increaseCap")
                    : t("taskExperience.saveCap")}
                </Button>
              </form>
            )}
          {memoryOpen && (
            <div className="space-y-2 border-t pt-2">
              <p className="text-muted-foreground">
                {t("taskExperience.memoryHelp")}
              </p>
              {memory.error && <p role="alert">{faErrors.chat.generic}</p>}
              {memory.data?.decisions.length === 0 && (
                <p>{t("taskExperience.noMemory")}</p>
              )}
              {memory.data?.decisions.map((entry) => (
                <article className="rounded border p-2" key={entry.id}>
                  <p className="font-medium">{entry.decision}</p>
                  <p>{entry.rationale}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(`taskExperience.categories.${entry.category}`)} ·{" "}
                    {t("taskExperience.source", {
                      chat: entry.sourceChatId,
                      message: entry.sourceMessageId,
                    })}
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate(() =>
                        taskExperienceClient.forget({
                          chatId,
                          id: entry.id,
                          revision: memory.data!.revision,
                        }),
                      )
                    }
                  >
                    {t("taskExperience.forget")}
                  </Button>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
