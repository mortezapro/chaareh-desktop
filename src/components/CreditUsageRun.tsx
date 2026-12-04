import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { creditClient, creditText } from "@/ipc/types/credits";
import { queryKeys } from "@/lib/queryKeys";

export function CreditUsageRun({
  runId,
  teamId,
}: {
  runId: string;
  teamId?: string;
}) {
  const { t, i18n } = useTranslation("common");
  const report = useQuery({
    queryKey: queryKeys.credits.usageRun({ runId, teamId }),
    queryFn: () => creditClient.usageRun({ runId, teamId }),
    retry: false,
    gcTime: 0,
  });
  const exact = (value: string | null) =>
    value === null
      ? t("usageRun.unknown")
      : BigInt(value).toLocaleString(i18n.language);
  const date = (value: string) => new Date(value).toLocaleString(i18n.language);
  const data = !report.isError && !report.isFetching ? report.data : undefined;
  return (
    <section
      className="space-y-3 rounded border p-3"
      aria-label={t("usageRun.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>{t("usageRun.title")}</h3>
        <Button
          variant="outline"
          disabled={report.isFetching}
          onClick={() => void report.refetch()}
        >
          {t("aiCredits.load")}
        </Button>
      </div>
      <p className="break-all text-sm">
        <bdi>{runId}</bdi>
      </p>
      {report.isFetching && <p role="status">{t("usageRun.loading")}</p>}
      {report.isError && <p role="alert">{t("usageRun.failed")}</p>}
      {data && (
        <>
          <p>
            {t("usageRun.status")}: {data.status}
          </p>
          <p>
            {t("usageRun.source")}:{" "}
            {data.teamId ? (
              <>
                {t("usageRun.team")} · <bdi>{data.teamId}</bdi>
              </>
            ) : (
              t("aiCredits.personal")
            )}{" "}
            · {data.fundingKind}
          </p>
          <p>
            {t("usageRun.times")}: {date(data.startedAt)} —{" "}
            {date(data.updatedAt)}
          </p>
          <p>
            {t("usageRun.tokens")}: {exact(data.totals.totalTokens)}
          </p>
          <p>
            {t("usageRun.charge")}:{" "}
            {data.accountingVersion === "credits_v1"
              ? `${creditText(data.totals.chargedMicrocredits)} ${t("aiCredits.credits")}`
              : t("usageRun.raw")}
          </p>
          <p className="text-sm text-muted-foreground">{t("usageRun.help")}</p>
          {data.steps.some((step) => step.usageStatus !== "confirmed") && (
            <p role="status">{t("usageRun.uncertain")}</p>
          )}
          {!data.steps.length && <p>{t("usageRun.empty")}</p>}
          {data.steps.map((step) => (
            <details key={step.stepId} className="rounded border p-3">
              <summary>
                {t("usageRun.step")} {step.number.toLocaleString(i18n.language)}{" "}
                · {t(`usageRun.${step.usageStatus}`)}
              </summary>
              <dl className="space-y-1 break-words text-sm">
                <dt>{t("usageRun.model")}</dt>
                <dd>
                  <bdi>
                    {step.model ? "هوش مصنوعی چاره" : t("usageRun.unknown")}
                  </bdi>{" "}
                  · {step.tariffVersion || t("usageRun.unknown")}
                </dd>
                <dt>{t("usageRun.times")}</dt>
                <dd>
                  {date(step.startedAt)} —{" "}
                  {step.finishedAt
                    ? date(step.finishedAt)
                    : t("usageRun.pending")}
                </dd>
                <dt>{t("usageRun.tokenParts")}</dt>
                <dd>
                  {[
                    step.cachedInputTokens,
                    step.uncachedInputTokens,
                    step.outputTokens,
                    step.reasoningTokens,
                    step.totalTokens,
                  ]
                    .map(exact)
                    .join(" / ")}
                </dd>
                <dt>{t("aiCredits.reserved")}</dt>
                <dd>
                  {step.accountingVersion === "credits_v1"
                    ? `${creditText(step.reserved)} ${t("aiCredits.credits")}`
                    : `${exact(step.reserved)} ${t("usageRun.raw")}`}
                </dd>
                <dt>{t("usageRun.charge")}</dt>
                <dd>
                  {step.accountingVersion === "credits_v1"
                    ? `${creditText(step.chargedMicrocredits)} ${t("aiCredits.credits")}`
                    : t("usageRun.raw")}
                </dd>
                <dt>{t("usageRun.tariff")}</dt>
                <dd>
                  {step.tariff
                    ? [
                        step.tariff.cachedInput,
                        step.tariff.uncachedInput,
                        step.tariff.output,
                      ]
                        .map(exact)
                        .join(" / ")
                    : t("usageRun.unknown")}
                </dd>
              </dl>
            </details>
          ))}
          <p className="text-sm text-muted-foreground">
            {t("aiCredits.load")}: {date(data.asOf)}
          </p>
        </>
      )}
    </section>
  );
}
