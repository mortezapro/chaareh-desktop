import {
  ProductExperiencePanel,
  ProductRunFeedback,
} from "@/components/ProductExperiencePanel";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { managedAIClient } from "@/ipc/types/managed_ai";
import { Button } from "@/components/ui/button";
import { CreditBillingPanel } from "@/components/CreditBillingPanel";
import { creditClient } from "@/ipc/types/credits";
import { BudgetPreviewControls } from "@/components/BudgetPreviewControls";
import { queryKeys } from "@/lib/queryKeys";

export default function ManagedChatsPage() {
  const cache = useQueryClient();
  const [selected, setSelected] = useState("");
  const [prompt, setPrompt] = useState("");
  const [localChat, setLocalChat] = useState("");
  const [finishedRun, setFinishedRun] = useState("");
  const [runId, setRunId] = useState("");
  const [failure, setFailure] = useState("");
  const [approvalKey, setApprovalKey] = useState("");
  const funding = useQuery({
    queryKey: queryKeys.credits.funding,
    queryFn: () => creditClient.funding(),
  });
  const list = useQuery({
    queryKey: ["managed-conversations"],
    queryFn: () => managedAIClient.list(),
    refetchInterval: 10000,
  });
  const messages = useQuery({
    queryKey: ["managed-messages", selected],
    queryFn: () => managedAIClient.messages({ conversationId: selected }),
    enabled: !!selected,
    refetchInterval: runId ? 1000 : 10000,
  });
  useQuery({
    queryKey: ["managed-run", runId],
    queryFn: async () => {
      const state = await managedAIClient.run({ runId });
      if (!["queued", "running", "budget_paused"].includes(state.status)) {
        setRunId("");
        if (
          ["completed", "failed", "cancelled", "interrupted"].includes(
            state.status,
          )
        )
          setFinishedRun(state.id);
        if (state.errorCode) setFailure(state.errorCode);
        if (state.status === "awaiting_tool_results")
          setFailure("Continue this tool run in its original desktop chat.");
        void cache.invalidateQueries({
          queryKey: ["managed-messages", selected],
        });
      }
      return state;
    },
    enabled: !!runId,
    refetchInterval: 1000,
  });
  const send = useMutation({
    mutationFn: async () => {
      if (
        !prompt.trim() ||
        runId ||
        !funding.data ||
        approvalKey !== previewKey
      )
        throw new Error("ابتدا پیش‌نمایش همین درخواست را دریافت و تأیید کنید.");
      const currentFunding = await creditClient.funding();
      if (
        currentFunding.teamId !== funding.data.teamId ||
        currentFunding.maxSpendMicrocredits !==
          funding.data.maxSpendMicrocredits
      ) {
        setApprovalKey("");
        await cache.invalidateQueries({ queryKey: queryKeys.credits.funding });
        throw new Error(
          "منبع مالی یا سقف تغییر کرده است؛ پیش‌نمایش تازه را دریافت و تأیید کنید.",
        );
      }
      setApprovalKey("");
      const conversation = selected
        ? messages.data?.conversation
        : await managedAIClient.create({ title: prompt.slice(0, 80) });
      if (!conversation)
        throw new Error("Refresh the conversation before sending.");
      const run = await managedAIClient.start({
        conversationId: conversation.id,
        content: prompt.trim(),
        teamId: currentFunding.teamId ?? null,
        maxSpendMicrocredits: currentFunding.maxSpendMicrocredits,
        expectedVersion: conversation.version,
      });
      setSelected(conversation.id);
      setRunId(run.id);
      setPrompt("");
      void cache.invalidateQueries({ queryKey: ["managed-conversations"] });
    },
    onError: (error) => setFailure(String(error)),
  });
  const previewKey = JSON.stringify([
    prompt.trim(),
    selected,
    messages.data?.conversation.version ?? 0,
    funding.data?.teamId ?? null,
    funding.data?.maxSpendMicrocredits ?? null,
  ]);
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">گفت‌وگوهای حساب چاره</h1>
        <Link to="/">خانه</Link>
      </header>
      <ProductExperiencePanel
        onSample={(value) => {
          setPrompt(value);
          setApprovalKey("");
        }}
      />
      <CreditBillingPanel />
      {finishedRun && (
        <ProductRunFeedback key={finishedRun} runId={finishedRun} />
      )}
      <p>
        گفت‌وگوهای وب و دسکتاپ در حساب تو همگام می‌شوند. اجرای ابزارها به همان
        گفت‌وگوی محلی و دستگاه آغازکننده وابسته است.
      </p>
      <div className="flex gap-2">
        <select
          aria-label="گفت‌وگوهای مرکزی"
          value={selected}
          disabled={!!runId}
          onChange={(event) => setSelected(event.target.value)}
          className="rounded border p-2"
        >
          <option value="">گفت‌وگوی تازه</option>
          {list.data?.conversations.map((value) => (
            <option key={value.id} value={value.id}>
              {value.title}
            </option>
          ))}
        </select>
        {selected && (
          <Button
            variant="outline"
            disabled={!!runId}
            onClick={() => {
              if (
                window.confirm(
                  "Delete this conversation from your central account?",
                )
              )
                void managedAIClient
                  .remove({ conversationId: selected })
                  .then(() => {
                    setSelected("");
                    void cache.invalidateQueries({
                      queryKey: ["managed-conversations"],
                    });
                  })
                  .catch((error) => setFailure(String(error)));
            }}
          >
            حذف
          </Button>
        )}
      </div>
      {list.error && <p role="alert">{String(list.error)}</p>}
      <section className="min-h-40 space-y-4 rounded border p-4">
        {messages.data?.messages.map((value) => (
          <article key={value.id}>
            <strong>{value.message.role === "user" ? "تو" : "هم‌کد"}</strong>
            <p className="whitespace-pre-wrap">{value.message.content}</p>
          </article>
        ))}
        {runId && (
          <p role="status">هوش مصنوعی چاره is generating a response…</p>
        )}
      </section>
      {failure && <p role="alert">{failure}</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setFailure("");
          send.mutate();
        }}
        className="space-y-2"
      >
        <textarea
          aria-label="پیام به مدل مرکزی"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          disabled={!!runId || send.isPending}
          maxLength={100000}
          className="min-h-28 w-full rounded border p-3"
        />
        <div className="flex gap-2">
          <BudgetPreviewControls
            previewKey={previewKey}
            prompt={prompt}
            conversationId={selected}
            funding={funding.data}
            busy={!!runId || send.isPending}
            approvalKey={approvalKey}
            setApprovalKey={setApprovalKey}
          />
          <Button
            disabled={
              !prompt.trim() ||
              !!runId ||
              send.isPending ||
              !funding.data ||
              approvalKey !== previewKey
            }
          >
            ارسال
          </Button>
          {runId && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void managedAIClient.cancel({ runId }).then(() => setRunId(""))
              }
            >
              توقف
            </Button>
          )}
        </div>
      </form>
      {funding.error && <p role="alert">{String(funding.error)}</p>}
      <section className="flex items-center gap-2 rounded border p-3">
        <label>
          انتقال صریح گفت‌وگوی محلی با شناسه
          <input
            aria-label="شناسه گفت‌وگوی محلی"
            type="number"
            min="1"
            value={localChat}
            onChange={(event) => setLocalChat(event.target.value)}
            className="mx-2 w-24 rounded border p-2"
          />
        </label>
        <Button
          variant="outline"
          disabled={!localChat || !!runId}
          onClick={() => {
            if (
              window.confirm(
                "Upload this selected local conversation to your central account?",
              )
            )
              void managedAIClient
                .importLocal({ chatId: Number(localChat) })
                .then((value) => {
                  setSelected(value.id);
                  void cache.invalidateQueries({
                    queryKey: ["managed-conversations"],
                  });
                })
                .catch((error) => setFailure(String(error)));
          }}
        >
          انتقال انتخاب‌شده
        </Button>
      </section>
    </main>
  );
}
