import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { managedAIClient } from "@/ipc/types/managed_ai";
import { creditText } from "@/ipc/types/credits";
import { queryKeys } from "@/lib/queryKeys";
import { budgetMessages } from "@/lib/budget-messages";

export function BudgetPreviewControls({
  previewKey,
  prompt,
  conversationId,
  funding,
  busy,
  approvalKey,
  setApprovalKey,
}: {
  previewKey: string;
  prompt: string;
  conversationId: string;
  funding: { teamId?: string; maxSpendMicrocredits: string } | undefined;
  busy: boolean;
  approvalKey: string;
  setApprovalKey: (value: string) => void;
}) {
  const preview = useQuery({
    queryKey: queryKeys.credits.preview(previewKey),
    queryFn: () =>
      managedAIClient.preview({
        ...(conversationId ? { conversationId } : {}),
        start: {
          content: prompt.trim(),
          teamId: funding?.teamId ?? null,
          maxSpendMicrocredits: funding?.maxSpendMicrocredits,
        },
      }),
    enabled: false,
    gcTime: 0,
    retry: false,
  });
  useEffect(() => {
    setApprovalKey("");
  }, [previewKey, setApprovalKey]);
  const estimate =
    !preview.isFetching && !preview.isError ? preview.data : undefined;
  return (
    <section className="space-y-2 rounded border p-3">
      <Button
        type="button"
        variant="outline"
        disabled={busy || !funding || !prompt.trim() || preview.isFetching}
        onClick={() => {
          setApprovalKey("");
          void preview.refetch();
        }}
      >
        برآورد هزینه پیش از ارسال
      </Button>
      {preview.isFetching && <p role="status">در حال دریافت پیش‌نمایش…</p>}
      {preview.isError && <p role="alert">{String(preview.error)}</p>}
      {estimate && (
        <>
          <p>
            منبع مالی:{" "}
            {estimate.teamId
              ? "حساب تیم"
              : estimate.fundingKind === "welcome"
                ? "هدیهٔ شروع کار"
                : "حساب شخصی"}{" "}
            · زمان برآورد: {new Date(estimate.asOf).toLocaleString("fa-IR")}
          </p>
          {estimate.unit === "credits" ? (
            <>
              <p>
                اعتبار قابل مصرف: {creditText(estimate.availableMicrocredits!)}{" "}
                · رزرو: {creditText(estimate.reservedMicrocredits!)} · مجاز برای
                شما: {creditText(estimate.authorizedMicrocredits!)} اعتبار
              </p>
              {estimate.teamId && (
                <p>
                  سهم باقی‌ماندهٔ عضو:{" "}
                  {estimate.memberRemainingMicrocredits === null
                    ? "بدون سقف فردی"
                    : `${creditText(estimate.memberRemainingMicrocredits)} اعتبار`}
                </p>
              )}
              <p>
                برآورد فراخوانی بعدی:{" "}
                {creditText(estimate.estimatedMinMicrocredits!)} تا{" "}
                {creditText(estimate.estimatedMaxMicrocredits!)} اعتبار · سقف کل
                کار: {creditText(estimate.maxSpendMicrocredits!)} اعتبار
              </p>
            </>
          ) : (
            <p>
              این کار از{" "}
              {estimate.fundingKind === "welcome"
                ? "هدیهٔ شروع کار"
                : "اشتراک توکن خام"}{" "}
              استفاده می‌کند؛ سقف و تخمین اعتباری برای آن اعمال نمی‌شود.
            </p>
          )}
          <p>
            رزرو و تخمین هزینهٔ قطعی نیستند. استدلال بخشی از خروجی است. سقف کار
            یکجا رزرو نمی‌شود؛ موجودی و مجوزها پیش از هر فراخوانی دوباره بررسی
            می‌شوند.
          </p>
          {estimate.warnings.map((code) => (
            <p key={code}>{budgetMessages[code]}</p>
          ))}
          {!!estimate.warnings.length && (
            <p>
              آستانهٔ هشدار:{" "}
              {estimate.warningPolicy.percent.toLocaleString("fa-IR")}٪ · نسخه:{" "}
              <bdi>{estimate.warningPolicy.version}</bdi>
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={approvalKey === previewKey}
              disabled={busy}
              onChange={(event) =>
                setApprovalKey(event.target.checked ? previewKey : "")
              }
            />
            منبع مالی، برآورد و محدودیت‌ها را بررسی کردم و ارسال این درخواست را
            تأیید می‌کنم.
          </label>
        </>
      )}
    </section>
  );
}
