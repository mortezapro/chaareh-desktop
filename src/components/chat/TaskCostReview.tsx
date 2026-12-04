import { useEffect, useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  Check,
  Clock3,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { creditInputValue, parseCreditInput } from "@/lib/credit-input";
import { budgetMessages } from "@/lib/budget-messages";
import { TaskCostPreview, type CostPreview } from "./TaskCostPreview";

export type CostDecision =
  | { type: "approve" }
  | { type: "cancel" }
  | { type: "revise"; cap: string };

// Key by approval ID: a new quote discards the old draft and decision state.
export function TaskCostReview({
  preview,
  expiresAt,
  onDecision,
}: {
  preview: CostPreview;
  expiresAt?: string;
  onDecision: (decision: CostDecision) => Promise<void>;
}) {
  const { t } = useTranslation("chat");
  const fieldId = useId();
  const [draft, setDraft] = useState(
    preview.maxSpendMicrocredits
      ? creditInputValue(preview.maxSpendMicrocredits)
      : "",
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  const action = useMutation({ mutationFn: onDecision });
  const parsed = parseCreditInput(draft);
  const dirty =
    preview.unit === "credits" && parsed !== preview.maxSpendMicrocredits;
  const seconds = expiresAt
    ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000))
    : null;
  const expired = seconds === 0;
  const locked = action.isPending || action.isSuccess;
  const complete =
    preview.unit !== "credits" ||
    (preview.estimatedMinMicrocredits != null &&
      preview.estimatedMaxMicrocredits != null &&
      preview.maxSpendMicrocredits != null &&
      preview.authorizedMicrocredits != null);
  const insufficient =
    preview.unit === "credits" &&
    preview.estimatedMinMicrocredits != null &&
    preview.authorizedMicrocredits != null &&
    BigInt(preview.estimatedMinMicrocredits) >
      BigInt(preview.authorizedMicrocredits);
  const capTooLow =
    preview.unit === "credits" &&
    preview.estimatedMinMicrocredits != null &&
    preview.maxSpendMicrocredits != null &&
    BigInt(preview.estimatedMinMicrocredits) >
      BigInt(preview.maxSpendMicrocredits);
  return (
    <section
      aria-label={t("taskExperience.costReviewTitle")}
      className="overflow-hidden rounded-2xl border border-primary/20 bg-background shadow-sm"
    >
      <div className="max-h-[min(65vh,36rem)] space-y-4 overflow-y-auto p-4 scrollbar-on-hover">
        <TaskCostPreview preview={preview} />
        {preview.unit === "credits" && (
          <form
            className="space-y-2 rounded-xl bg-muted/40 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (parsed && dirty && !locked && !expired)
                action.mutate({ type: "revise", cap: parsed });
            }}
          >
            <label htmlFor={fieldId} className="text-xs font-medium">
              {t("taskExperience.editReviewCap")}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center rounded-lg border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
                <input
                  id={fieldId}
                  aria-invalid={!parsed}
                  aria-describedby={`${fieldId}-help`}
                  inputMode="decimal"
                  dir="ltr"
                  value={draft}
                  disabled={locked || expired}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    action.reset();
                  }}
                  className="min-w-0 w-full bg-transparent py-2 text-sm tabular-nums outline-none"
                />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("taskExperience.creditUnit")}
                </span>
              </div>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={!parsed || !dirty || locked || expired}
              >
                <RefreshCw size={13} aria-hidden="true" />
                {t("taskExperience.updateEstimate")}
              </Button>
            </div>
            <p
              id={`${fieldId}-help`}
              className={`text-xs leading-relaxed ${!parsed ? "text-destructive" : "text-muted-foreground"}`}
            >
              {!parsed
                ? t("taskExperience.reviewCapInvalid")
                : dirty
                  ? t("taskExperience.changedCapHelp")
                  : t("taskExperience.editCapHelp")}
            </p>
          </form>
        )}
        {(insufficient || capTooLow) && (
          <p
            role="alert"
            className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-300"
          >
            {insufficient
              ? t("taskExperience.notEnoughCredit")
              : t("taskExperience.capTooLow")}
          </p>
        )}
        {preview.warnings
          .filter(
            (warning) =>
              !["insufficient_credits", "run_budget_paused"].includes(warning),
          )
          .map((warning) => (
            <p
              key={warning}
              className="text-xs leading-relaxed text-muted-foreground"
            >
              {budgetMessages[warning] || warning}
            </p>
          ))}
        {action.error && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive"
          >
            {action.error.message}
          </p>
        )}
        {expired && (
          <p role="alert" className="text-xs text-destructive">
            {t("taskExperience.reviewExpired")}
          </p>
        )}
      </div>
      <div className="space-y-3 border-t bg-muted/20 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={13} aria-hidden="true" />
            {t("taskExperience.noChargeYet")}
          </span>
          {seconds !== null && (
            <span className="flex items-center gap-1 tabular-nums">
              <Clock3 size={12} aria-hidden="true" />
              <bdi>
                {Math.floor(seconds / 60)}:
                {String(seconds % 60).padStart(2, "0")}
              </bdi>
            </span>
          )}
        </div>
        {locked ? (
          <p
            role="status"
            className="flex min-h-9 items-center justify-center gap-2 text-sm font-medium"
          >
            {action.variables?.type === "cancel" ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Loader2
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {action.variables?.type === "revise"
              ? t("taskExperience.updatingEstimate")
              : action.variables?.type === "cancel"
                ? t("taskExperience.reviewCancelled")
                : t("taskExperience.startingApproved")}
          </p>
        ) : (
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={
                !complete || dirty || expired || insufficient || capTooLow
              }
              onClick={() => action.mutate({ type: "approve" })}
            >
              {t("taskExperience.approve")}
              <ArrowRight
                size={15}
                className="rtl:rotate-180"
                aria-hidden="true"
              />
            </Button>
            <Button
              variant="outline"
              onClick={() => action.mutate({ type: "cancel" })}
            >
              <X size={14} aria-hidden="true" />
              {t("taskExperience.cancel")}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
