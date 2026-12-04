import type { z } from "zod";
import type { managedAIContracts } from "@/ipc/types/managed_ai";
import { creditText } from "@/ipc/types/credits";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CircleCheck,
  Coins,
  Info,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { creditPercent } from "@/lib/credit-input";

export type CostPreview = z.infer<typeof managedAIContracts.preview.output>;

export function TaskCostPreview({ preview }: { preview: CostPreview }) {
  const { t, i18n } = useTranslation("chat");
  const amount = (value: string | null) =>
    value == null ? t("taskExperience.unknown") : creditText(value);
  const complete =
    preview.estimatedMinMicrocredits != null &&
    preview.estimatedMaxMicrocredits != null &&
    preview.maxSpendMicrocredits != null;
  const pressure =
    complete &&
    BigInt(preview.estimatedMaxMicrocredits!) >
      BigInt(preview.maxSpendMicrocredits!);
  const share = complete
    ? creditPercent(
        preview.estimatedMaxMicrocredits!,
        preview.maxSpendMicrocredits!,
      )
    : 0;
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl bg-primary/10 p-2.5 text-primary">
          <Sparkles aria-hidden="true" size={22} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold tracking-tight">
            {t("taskExperience.costReviewTitle")}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("taskExperience.beforeApproval")}
          </p>
        </div>
      </div>
      <ol
        aria-label={t("taskExperience.reviewSteps")}
        className="flex items-center gap-2 text-xs text-muted-foreground"
      >
        <li className="flex items-center gap-1 font-medium text-primary">
          <CircleCheck size={13} aria-hidden="true" />
          {t("taskExperience.stepEstimate")}
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="ms-1 rtl:rotate-180"
          />
        </li>
        <li
          aria-current="step"
          className="flex items-center gap-2 font-medium text-foreground"
        >
          {t("taskExperience.stepDecision")}
          <ArrowRight size={12} aria-hidden="true" className="rtl:rotate-180" />
        </li>
        <li>{t("taskExperience.stepExecute")}</li>
      </ol>
      {preview.unit === "credits" ? (
        <>
          <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/10 via-background to-background p-4">
            <Coins
              aria-hidden="true"
              size={72}
              className="pointer-events-none absolute -end-3 -top-2 text-primary/5"
            />
            <p className="text-xs font-medium text-muted-foreground">
              {t("taskExperience.nextCallEstimate")}
            </p>
            <p className="mt-2 flex flex-wrap items-baseline gap-2">
              <bdi className="text-3xl font-semibold tracking-tight tabular-nums">
                {amount(preview.estimatedMinMicrocredits)}–
                {amount(preview.estimatedMaxMicrocredits)}
              </bdi>
              <span className="text-sm text-muted-foreground">
                {t("taskExperience.creditUnit")}
              </span>
            </p>
            <div className="mt-4 flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={14} aria-hidden="true" />
                {t("taskExperience.cap")}
              </span>
              <bdi className="font-semibold tabular-nums">
                {amount(preview.maxSpendMicrocredits)}{" "}
                {t("taskExperience.creditUnit")}
              </bdi>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary/10"
              aria-hidden="true"
            >
              <div
                className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${pressure ? "bg-amber-500" : "bg-primary"}`}
                style={{ width: `${share}%` }}
              />
            </div>
            <p
              className={`mt-2 text-xs leading-relaxed ${pressure ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}
            >
              {pressure
                ? t("taskExperience.capPressureHelp")
                : t("taskExperience.capProtection")}
            </p>
          </div>
          {!complete && (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t("taskExperience.costUnavailable")}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="min-w-0 rounded-xl border bg-background p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-muted-foreground">
                <Wallet size={13} aria-hidden="true" />
                {t("taskExperience.available")}
              </p>
              <p className="break-words font-medium tabular-nums">
                <bdi>{amount(preview.authorizedMicrocredits)}</bdi>{" "}
                {t("taskExperience.creditUnit")}
              </p>
            </div>
            <div className="min-w-0 rounded-xl border bg-background p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-muted-foreground">
                <Users size={13} aria-hidden="true" />
                {t("taskExperience.funding")}
              </p>
              <p className="font-medium">
                {preview.teamId
                  ? t("taskExperience.team")
                  : t("taskExperience.personal")}
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-xl border bg-primary/5 p-4 text-sm leading-relaxed">
          <p>{t("taskExperience.tokenAllowance")}</p>
          <p className="mt-2 text-muted-foreground">
            {t("taskExperience.funding")}:{" "}
            {preview.teamId
              ? t("taskExperience.team")
              : preview.fundingKind === "welcome"
                ? t("taskExperience.welcomeFunding")
                : t("taskExperience.personal")}
          </p>
        </div>
      )}
      <details className="group rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1 font-medium text-foreground">
          <Info size={13} aria-hidden="true" className="me-1.5 inline" />
          {t("taskExperience.howCalculated")}
        </summary>
        <div className="space-y-2 pb-1 pt-2 leading-relaxed">
          <p>{t("taskExperience.wholeTaskHelp")}</p>
          {preview.estimatedInputTokens !== undefined && (
            <p>
              {t("taskExperience.estimatedInput")}:{" "}
              <bdi>
                {BigInt(preview.estimatedInputTokens).toLocaleString(
                  i18n.language,
                )}
              </bdi>
            </p>
          )}
          <p>{t("taskExperience.approvalHelp")}</p>
          {preview.asOf && (
            <p>
              {t("taskExperience.estimateUpdated")}:{" "}
              <bdi>
                {new Date(preview.asOf).toLocaleTimeString(i18n.language, {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </bdi>
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
