import { useEffect, useMemo, useState } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Loader2,
  Square,
  Wrench,
} from "lucide-react";

import { AutoFixReviewIssuesSwitch } from "@/components/settings/SubagentSettings";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSettings } from "@/hooks/useSettings";
import { useStreamChat } from "@/hooks/useStreamChat";
import {
  ipc,
  isSubagentActive,
  isSubagentAcceptingMessages,
  type SubagentThreadSummary,
} from "@/ipc/types";
import { queryKeys } from "@/lib/queryKeys";
import { ischarehProEnabled } from "@/lib/schemas";
import { showError } from "@/lib/toast";
import { setPendingReviewContinuation } from "@/hooks/subagentReviewContinuation";
import { localizedReviewTaskName } from "@/shared/reviewTaskName";

const MAX_RENDERED_REPORT_CHARS = 100_000;

export function SubagentTeamCard({
  chatId,
  messageId,
  rootIsStreaming = false,
  showReviewAction = true,
  hideInlineThreads = false,
}: {
  chatId: number;
  messageId: number;
  rootIsStreaming?: boolean;
  showReviewAction?: boolean;
  hideInlineThreads?: boolean;
}) {
  const { settings } = useSettings();
  const { streamMessage } = useStreamChat();
  const queryClient = useQueryClient();
  const queryKey = queryKeys.subagents.byChat({ chatId });
  const [expanded, setExpanded] = useState(true);
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>(
    {},
  );
  const [expandedThreadIds, setExpandedThreadIds] = useState<Set<string>>(
    new Set(),
  );
  const [now, setNow] = useState(Date.now());
  const isPro = settings ? ischarehProEnabled(settings) : false;
  const query = useQuery({
    queryKey,
    queryFn: () => ipc.agent.listSubagents({ chatId }),
    enabled: isPro,
  });
  const threads = query.data ?? [];
  const visibleThreads = useMemo(
    () =>
      threads.filter(
        (thread) =>
          thread.sourceMessageId === messageId &&
          (!hideInlineThreads || thread.invocationSource !== "model"),
      ),
    [hideInlineThreads, messageId, threads],
  );
  const invalidateThreads = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.subagents.all });
  const cancelMutation = useMutation({
    mutationFn: (threadId: string) =>
      ipc.agent.cancelSubagent({ chatId, threadId }),
    onSuccess: invalidateThreads,
    onError: (error) => showError(error),
  });
  const fixReviewMutation = useMutation({
    mutationFn: async (thread: SubagentThreadSummary) => {
      const { prompt } = await ipc.agent.fixReviewFindings({
        chatId,
        threadId: thread.id,
      });
      const remediated = await new Promise<"completed" | "failed" | "paused">(
        (resolve) => {
          void streamMessage({
            prompt,
            chatId,
            requestedChatMode: "local-agent",
            onSettled: ({ success, pausedByStepLimit }) =>
              resolve(
                pausedByStepLimit ? "paused" : success ? "completed" : "failed",
              ),
          });
        },
      );
      if (remediated === "paused") {
        setPendingReviewContinuation(chatId, async () => {
          try {
            await ipc.agent.runAutoReviewBarrier({
              chatId,
              verification: true,
            });
          } catch (error) {
            showError(error);
          } finally {
            await invalidateThreads();
          }
        });
        return;
      }
      if (remediated === "completed") {
        await ipc.agent.runAutoReviewBarrier({ chatId, verification: true });
      } else {
        await ipc.agent.skipReviewAutoFix({
          chatId,
          threadId: thread.id,
          remediationFailed: true,
        });
      }
    },
    onSuccess: invalidateThreads,
    onError: (error) => showError(error),
  });
  const skipAutoFixMutation = useMutation({
    mutationFn: (threadId: string) =>
      ipc.agent.skipReviewAutoFix({ chatId, threadId }),
    onSuccess: invalidateThreads,
    onError: (error) => showError(error),
  });
  const sendMessageMutation = useMutation({
    mutationFn: ({
      threadId,
      message,
    }: {
      threadId: string;
      message: string;
    }) => ipc.agent.sendSubagentMessage({ chatId, threadId, message }),
    onSuccess: (_result, { threadId }) => {
      setMessageDrafts((drafts) => ({ ...drafts, [threadId]: "" }));
      void invalidateThreads();
    },
    onError: (error) => showError(error),
  });
  const followupMutation = useMutation({
    mutationFn: async ({
      thread,
      message,
    }: {
      thread: SubagentThreadSummary;
      message: string;
    }) => {
      if (thread.persona === "reviewer") {
        await ipc.agent.followupSubagent({
          chatId,
          threadId: thread.id,
          message,
        });
        return true;
      }
      if (thread.persona !== "explorer") return false;

      return new Promise<boolean>((resolve) => {
        void streamMessage({
          prompt: [
            "Continue an existing Explorer sub-agent by calling followup_task with exactly these arguments:",
            `thread_id: ${JSON.stringify(thread.id)}`,
            `message: ${JSON.stringify(message)}`,
            "Wait for the Explorer to finish, then summarize its result.",
          ].join("\n"),
          chatId,
          requestedChatMode: "local-agent",
          onSettled: ({ success }) => resolve(success),
        });
      });
    },
    onSuccess: (success, { thread }) => {
      if (!success) return;
      const threadId = thread.id;
      setMessageDrafts((drafts) => ({ ...drafts, [threadId]: "" }));
      void invalidateThreads();
    },
    onError: (error) => showError(error),
  });

  useEffect(() => {
    if (!showReviewAction) return;
    return ipc.events.agent.onSubagentUpdate((event) => {
      if (event.chatId === chatId)
        void queryClient.invalidateQueries({
          queryKey: queryKeys.subagents.byChat({ chatId }),
        });
    });
  }, [chatId, queryClient, showReviewAction]);
  useEffect(() => {
    const activeDeadlines =
      visibleThreads
        .map((thread) => thread.autoFixAt?.getTime())
        .filter((deadline): deadline is number =>
          deadline ? deadline > Date.now() : false,
        ) ?? [];
    if (activeDeadlines.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNow(now);
      if (activeDeadlines.every((deadline) => deadline <= now)) {
        clearInterval(timer);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [visibleThreads]);
  const transcriptQueries = useQueries({
    queries: visibleThreads.map((thread) => ({
      queryKey: queryKeys.subagents.messages({ chatId, threadId: thread.id }),
      queryFn: () =>
        ipc.agent.getSubagentMessages({ chatId, threadId: thread.id }),
      enabled: isPro && expandedThreadIds.has(thread.id),
    })),
  });
  const transcriptQueriesByThreadId = new Map(
    visibleThreads.map((thread, index) => [
      thread.id,
      transcriptQueries[index],
    ]),
  );
  if (!isPro) return null;
  if (query.isPending) {
    if (!showReviewAction) return null;
    return (
      <div className="mt-3 flex items-center gap-2 rounded-lg border bg-muted/20 p-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> در حال بارگیری گروه عامل‌ها
      </div>
    );
  }
  if (query.isError) {
    if (!showReviewAction) return null;
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-muted/20 p-2 text-sm">
        <span className="text-destructive">گروه عامل‌ها بارگیری نشد.</span>
        <Button size="sm" variant="outline" onClick={() => query.refetch()}>
          تلاش دوباره
        </Button>
      </div>
    );
  }
  const review = threads.find(
    (thread) =>
      thread.persona === "reviewer" && thread.sourceMessageId === messageId,
  );
  const findingCount = Number(review?.result?.findingCount ?? 0);
  const report =
    typeof review?.result?.report === "string" ? review.result.report : null;
  if (rootIsStreaming && visibleThreads.length === 0) return null;
  if (visibleThreads.length === 0) return null;

  return (
    <div className="mt-3 rounded-lg border bg-muted/20 text-sm">
      <div className="flex items-center justify-between gap-2 p-2">
        {visibleThreads.length > 0 && (
          <button
            className="flex items-center gap-2 font-medium"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            <Bot className="h-4 w-4" /> گروه عامل‌ها
            <span className="text-xs text-muted-foreground">
              {visibleThreads.length}
            </span>
          </button>
        )}
      </div>
      {expanded && visibleThreads.length > 0 && (
        <div className="space-y-2 border-t p-2">
          {visibleThreads.map((thread) => (
            <div key={thread.id} className="rounded-md bg-background p-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-medium capitalize">
                    {thread.persona}
                  </span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {localizedReviewTaskName(thread.taskName)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {statusLabel(thread)}
                  </span>
                  {isSubagentCancellable(thread.status) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`توقف ${thread.persona} ${localizedReviewTaskName(thread.taskName)}`}
                      disabled={
                        cancelMutation.isPending &&
                        cancelMutation.variables === thread.id
                      }
                      onClick={() => cancelMutation.mutate(thread.id)}
                    >
                      {cancelMutation.isPending &&
                      cancelMutation.variables === thread.id ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Square className="mr-1 h-3.5 w-3.5" />
                      )}
                      توقف
                    </Button>
                  )}
                </div>
              </div>
              {(thread.inputTokens > 0 || thread.outputTokens > 0) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {(thread.inputTokens + thread.outputTokens).toLocaleString()}{" "}
                  توکن · {thread.toolCallCount} فراخوانی ابزار
                </p>
              )}
              {thread.error && (
                <p className="mt-1 text-xs text-destructive">{thread.error}</p>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="mt-1"
                aria-label={`${expandedThreadIds.has(thread.id) ? "پنهان کردن" : "نمایش"} جزئیات ${thread.persona} ${localizedReviewTaskName(thread.taskName)}`}
                aria-expanded={expandedThreadIds.has(thread.id)}
                onClick={() =>
                  setExpandedThreadIds((current) => {
                    const next = new Set(current);
                    if (next.has(thread.id)) next.delete(thread.id);
                    else next.add(thread.id);
                    return next;
                  })
                }
              >
                {expandedThreadIds.has(thread.id) ? (
                  <ChevronDown className="mr-1 h-4 w-4" />
                ) : (
                  <ChevronRight className="mr-1 h-4 w-4" />
                )}
                {expandedThreadIds.has(thread.id)
                  ? "پنهان کردن جزئیات"
                  : "نمایش جزئیات"}
              </Button>
              {expandedThreadIds.has(thread.id) && (
                <div className="mt-2 space-y-2 border-l pl-3">
                  {thread.persona !== "reviewer" &&
                    typeof thread.result?.report === "string" && (
                      <pre
                        aria-label={`گزارش ${thread.persona}`}
                        className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs"
                      >
                        {thread.result.report.slice(
                          0,
                          MAX_RENDERED_REPORT_CHARS,
                        )}
                      </pre>
                    )}
                  <div aria-label={`رونوشت ${thread.persona}`}>
                    <p className="text-xs font-medium">رونوشت پایدار</p>
                    {transcriptQueriesByThreadId.get(thread.id)?.isPending ? (
                      <p className="text-xs text-muted-foreground">
                        در حال بارگذاری رونوشت…
                      </p>
                    ) : transcriptQueriesByThreadId.get(thread.id)?.isError ? (
                      <p className="text-xs text-destructive">
                        رونوشت بارگذاری نشد.
                      </p>
                    ) : transcriptQueriesByThreadId.get(thread.id)?.data
                        ?.length ? (
                      <ol className="mt-1 space-y-1">
                        {transcriptQueriesByThreadId
                          .get(thread.id)
                          ?.data?.map((message) => (
                            <li
                              key={message.id}
                              className="rounded bg-muted/60 p-2 text-xs"
                            >
                              <span className="font-medium capitalize">
                                {message.role}
                              </span>
                              <p className="mt-1 whitespace-pre-wrap">
                                {message.content}
                              </p>
                            </li>
                          ))}
                      </ol>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        هنوز پیام ماندگاری وجود ندارد.
                      </p>
                    )}
                  </div>
                </div>
              )}
              <div className="mt-2 space-y-2">
                <Textarea
                  aria-label={`پیام ${thread.persona} ${localizedReviewTaskName(thread.taskName)}`}
                  value={messageDrafts[thread.id] ?? ""}
                  maxLength={20_000}
                  rows={2}
                  placeholder={`ارسال پیام ماندگار به ${localizedReviewTaskName(thread.taskName)}`}
                  onChange={(event) =>
                    setMessageDrafts((drafts) => ({
                      ...drafts,
                      [thread.id]: event.target.value,
                    }))
                  }
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      !messageDrafts[thread.id]?.trim() ||
                      !isSubagentAcceptingMessages(thread.status) ||
                      (sendMessageMutation.isPending &&
                        sendMessageMutation.variables?.threadId ===
                          thread.id) ||
                      (followupMutation.isPending &&
                        followupMutation.variables?.thread.id === thread.id)
                    }
                    title={
                      isSubagentAcceptingMessages(thread.status)
                        ? undefined
                        : "برای ادامهٔ عامل غیرفعال، پیگیری را انتخاب کنید."
                    }
                    onClick={() =>
                      sendMessageMutation.mutate({
                        threadId: thread.id,
                        message: messageDrafts[thread.id].trim(),
                      })
                    }
                  >
                    {sendMessageMutation.isPending &&
                      sendMessageMutation.variables?.threadId === thread.id && (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      )}
                    ارسال پیام
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      !messageDrafts[thread.id]?.trim() ||
                      thread.persona === "implementer" ||
                      (thread.persona === "explorer" &&
                        !settings?.enableAdvancedSubagents) ||
                      (sendMessageMutation.isPending &&
                        sendMessageMutation.variables?.threadId ===
                          thread.id) ||
                      (followupMutation.isPending &&
                        followupMutation.variables?.thread.id === thread.id)
                    }
                    title={
                      thread.persona === "implementer"
                        ? "برای اینکه تغییرات بررسی و ثبت شوند، پیگیری عامل اجراکننده را از نوبت عامل اصلی آغاز کنید."
                        : thread.persona === "explorer" &&
                            !settings?.enableAdvancedSubagents
                          ? "برای ادامهٔ گفت‌وگوهای عامل کاوشگر، عامل‌های پیشرفته را در تنظیمات فعال کنید."
                          : undefined
                    }
                    onClick={() =>
                      followupMutation.mutate({
                        thread,
                        message: messageDrafts[thread.id].trim(),
                      })
                    }
                  >
                    {followupMutation.isPending &&
                      followupMutation.variables?.thread.id === thread.id && (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      )}
                    پیگیری
                  </Button>
                </div>
              </div>
              {thread.persona === "reviewer" &&
                thread.status === "auto_fix_countdown" &&
                thread.autoFixAt &&
                thread.autoFixAt.getTime() > now && (
                  <div className="mt-2 flex items-center justify-between rounded bg-amber-500/10 p-2 text-xs">
                    <span aria-live="polite">
                      اصلاح یافته‌ها تا{" "}
                      {Math.max(
                        0,
                        Math.ceil(
                          (thread.autoFixAt.getTime() - Date.now()) / 1000,
                        ),
                      )}
                      …
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={skipAutoFixMutation.isPending}
                      onClick={() => skipAutoFixMutation.mutate(thread.id)}
                    >
                      رد کردن اصلاح
                    </Button>
                  </div>
                )}
              {thread.persona === "reviewer" &&
                report &&
                thread.id === review?.id && (
                  <div className="mt-2 space-y-2">
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">
                      {report.slice(0, MAX_RENDERED_REPORT_CHARS)}
                    </pre>
                    {showReviewAction &&
                      findingCount > 0 &&
                      review.status === "completed" &&
                      !review.remediationSource && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            disabled={fixReviewMutation.isPending}
                            onClick={() => fixReviewMutation.mutate(thread)}
                          >
                            <Wrench className="mr-1 h-4 w-4" />
                            اصلاح یافته‌ها ({findingCount})
                          </Button>
                          <AutoFixReviewIssuesSwitch compact />
                        </div>
                      )}
                  </div>
                )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function statusLabel(thread: SubagentThreadSummary): string {
  if (thread.status === "stopping") {
    return "درخواست توقف ثبت شد · ابزار هنوز در حال پایان کار است";
  }
  if (thread.status === "completed" && thread.persona === "reviewer") {
    const count = Number(thread.result?.findingCount ?? 0);
    return count === 0 ? "یافته‌ای وجود ندارد" : `${count} یافته`;
  }
  return thread.status.replaceAll("_", " ");
}

function isSubagentCancellable(
  status: SubagentThreadSummary["status"],
): boolean {
  return isSubagentActive(status) && status !== "stopping";
}
