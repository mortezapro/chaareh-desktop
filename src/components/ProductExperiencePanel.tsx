import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { creditClient, creditText } from "@/ipc/types/credits";
import { Button } from "./ui/button";

export function ProductExperiencePanel({
  onSample,
}: {
  onSample?: (value: string) => void;
}) {
  const { t, i18n } = useTranslation("common");
  const [before, setBefore] = useState<string | undefined>();
  const guide = useQuery({
    queryKey: ["product", "onboarding"],
    queryFn: () => creditClient.onboarding(),
    retry: false,
    gcTime: 0,
  });
  const inbox = useQuery({
    queryKey: ["product", "inbox", before],
    queryFn: () => creditClient.notifications({ before }),
    retry: false,
    gcTime: 0,
  });
  const status = useQuery({
    queryKey: ["product", "status"],
    queryFn: () => creditClient.serviceStatus(),
    retry: false,
    gcTime: 0,
  });
  const work = useQuery({
    queryKey: ["product", "work"],
    queryFn: () => creditClient.recoveringRuns(),
    retry: false,
    gcTime: 0,
  });
  const toggle = useMutation({
    mutationFn: () =>
      creditClient.setOnboarding({
        dismissed: !guide.data!.dismissed,
        expectedRevision: guide.data!.revision,
      }),
    onSuccess: () => guide.refetch(),
  });
  const read = useMutation({
    mutationFn: (id: string) => creditClient.readNotification({ id }),
    onSuccess: () => inbox.refetch(),
  });
  const notificationLabel = (kind: string) =>
    ({
      wallet_threshold: t("productExperience.walletThreshold"),
      member_threshold: t("productExperience.memberThreshold"),
      expiry: t("productExperience.expiryNotice"),
      budget_paused: t("productExperience.budgetNotice"),
      payment_review: t("productExperience.reviewNotice"),
    })[kind] || t("productExperience.notifications");
  const date = (value: string) => new Date(value).toLocaleString(i18n.language);
  const error =
    guide.error ||
    inbox.error ||
    status.error ||
    work.error ||
    toggle.error ||
    read.error;
  return (
    <section className="space-y-3 rounded border p-4">
      <h2>{t("productExperience.title")}</h2>
      <Button
        variant="outline"
        onClick={() => {
          void guide.refetch();
          void inbox.refetch();
          void status.refetch();
          void work.refetch();
        }}
      >
        {t("productExperience.refresh")}
      </Button>
      {error && <p role="alert">{t("productExperience.unavailable")}</p>}
      {guide.data && !guide.isFetching && !guide.isError && (
        <div>
          <Button
            variant="outline"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate()}
            aria-expanded={!guide.data.dismissed}
          >
            {guide.data.dismissed
              ? t("productExperience.showGuide")
              : t("productExperience.hideGuide")}
          </Button>
          {!guide.data.dismissed && (
            <>
              <p>
                {t("productExperience.credit")}:{" "}
                {creditText(guide.data.availableMicrocredits)} ·{" "}
                {t("productExperience.subscription")}:{" "}
                {guide.data.hasPaidSubscription
                  ? t("productExperience.yes")
                  : t("productExperience.no")}
              </p>
              {guide.data.welcome ? (
                <p>
                  {t("productExperience.welcome")}:{" "}
                  {guide.data.welcome.active
                    ? t("productExperience.active")
                    : t("productExperience.expired")}{" "}
                  · {guide.data.welcome.usedTokens} /{" "}
                  {guide.data.welcome.totalTokens} ·{" "}
                  {date(guide.data.welcome.expiresAt)}
                  <br />
                  {t("productExperience.daily")}:{" "}
                  {guide.data.welcome.dailyUsedTokens} /{" "}
                  {guide.data.welcome.dailyLimitTokens} ·{" "}
                  {guide.data.welcome.dailyResetAt} UTC
                </p>
              ) : (
                <p>{t("productExperience.noWelcome")}</p>
              )}
              <p>
                {guide.data.firstRunCompleted
                  ? t("productExperience.firstComplete")
                  : t("productExperience.firstPending")}
              </p>
              {onSample && (
                <Button
                  variant="outline"
                  onClick={() => onSample(t("productExperience.sample"))}
                >
                  {t("productExperience.useSample")}
                </Button>
              )}
              <p>{t("productExperience.noAutoRun")}</p>
            </>
          )}
        </div>
      )}
      <details>
        <summary>{t("productExperience.status")}</summary>
        <p>{t("productExperience.unknownHelp")}</p>
        {!status.isFetching &&
          !status.isError &&
          status.data?.components.map((c) => (
            <p key={c.component}>
              {c.component}: {c.state} · {c.updatedAt ? date(c.updatedAt) : "—"}{" "}
              · {c.message}
            </p>
          ))}
        {!work.isFetching &&
          !work.isError &&
          work.data?.map((run) => (
            <p key={run.runId}>
              <bdi>{run.runId}</bdi> · {run.status} · {date(run.updatedAt)}
              {run.resumeBefore && <> · {date(run.resumeBefore)}</>}
            </p>
          ))}
      </details>
      <details>
        <summary>
          {t("productExperience.notifications")} (
          {inbox.isError || inbox.isFetching ? "—" : inbox.data?.unread || "0"})
        </summary>
        {!inbox.isFetching &&
          !inbox.isError &&
          inbox.data?.items.map((n) => (
            <article className="my-2 rounded border p-2" key={n.id}>
              <p>
                {notificationLabel(n.kind)}{" "}
                {n.threshold !== null && `${n.threshold}%`} ·{" "}
                {date(n.createdAt)}
              </p>
              {n.periodEnd && (
                <p>
                  {t("productExperience.periodEnd")}: {date(n.periodEnd)}
                </p>
              )}
              {!n.readAt && (
                <Button
                  variant="outline"
                  disabled={read.isPending}
                  onClick={() => read.mutate(n.id)}
                >
                  {t("productExperience.markRead")}
                </Button>
              )}
            </article>
          ))}
        <Button
          variant="outline"
          disabled={inbox.isFetching}
          onClick={() => setBefore(undefined)}
        >
          {t("productExperience.newest")}
        </Button>
        {inbox.data?.items.length === 20 && (
          <Button
            variant="outline"
            onClick={() => setBefore(inbox.data?.items.at(-1)?.id)}
          >
            {t("productExperience.more")}
          </Button>
        )}
      </details>
    </section>
  );
}

export function ProductRunFeedback({ runId }: { runId: string }) {
  const { t } = useTranslation("common");
  const feedback = useQuery({
    queryKey: ["product", "feedback", runId],
    queryFn: () => creditClient.feedback({ runId }),
    retry: false,
    gcTime: 0,
  });
  const [category, setCategory] = useState<
      "completed" | "partial" | "failed" | null
    >(null),
    [comment, setComment] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (remove: boolean) =>
      creditClient.saveFeedback({
        runId,
        idempotencyKey: crypto.randomUUID(),
        category: category ?? feedback.data?.category ?? "completed",
        comment: comment ?? feedback.data?.comment ?? "",
        expectedRevision: feedback.data!.revision,
        delete: remove,
      }),
    onSuccess: (value) => {
      setComment(value.comment);
      void feedback.refetch();
    },
  });
  if (!feedback.data || feedback.isError || feedback.isFetching) return null;
  return (
    <form
      className="space-y-2 rounded border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(false);
      }}
    >
      <h3>{t("productExperience.feedback")}</h3>
      <p>{t("productExperience.feedbackPrivacy")}</p>
      <label>
        {t("productExperience.result")}
        <select
          className="rounded border p-2"
          value={category ?? feedback.data.category ?? "completed"}
          onChange={(e) => setCategory(e.target.value as typeof category)}
        >
          <option value="completed">{t("productExperience.completed")}</option>
          <option value="partial">{t("productExperience.partial")}</option>
          <option value="failed">{t("productExperience.failed")}</option>
        </select>
      </label>
      <label>
        {t("productExperience.comment")}
        <textarea
          className="w-full rounded border p-2"
          value={comment ?? feedback.data.comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <Button
        disabled={
          save.isPending ||
          Array.from(comment ?? feedback.data.comment).length > 1000
        }
      >
        {t("productExperience.save")}
      </Button>
      {!feedback.data.deleted && (
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending}
          onClick={() => save.mutate(true)}
        >
          {t("productExperience.delete")}
        </Button>
      )}
      {save.error && (
        <p role="alert">{t("productExperience.refreshConflict")}</p>
      )}
      <Button
        type="button"
        variant="outline"
        onClick={() => void feedback.refetch()}
      >
        {t("productExperience.refresh")}
      </Button>
    </form>
  );
}
