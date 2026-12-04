import { dialog } from "electron";
import { managedAIContracts } from "../types/managed_ai";
import { creditText } from "../types/credits";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { budgetMessages } from "@/lib/budget-messages";

// The adapter has the actual context/tool payload; approve that immutable
// snapshot in main before starting a new local-agent run. Resumed tool steps
// keep their original server-owned funding and never create a second run.
export function parseManagedAdmission(raw: unknown) {
  const preview = managedAIContracts.preview.output.parse(raw);
  if (
    preview.unit === "credits" &&
    (preview.estimatedMinMicrocredits === null ||
      preview.estimatedMaxMicrocredits === null ||
      preview.maxSpendMicrocredits === null ||
      preview.authorizedMicrocredits === null ||
      BigInt(preview.estimatedMinMicrocredits) >
        BigInt(preview.estimatedMaxMicrocredits) ||
      BigInt(preview.maxSpendMicrocredits) < 0n)
  )
    throw new charehError(
      "برآورد هزینه در دسترس نیست. پیش از اجرا دوباره تلاش کنید.",
      charehErrorKind.Precondition,
    );
  return preview;
}

// Sending a request authorizes ordinary use within the selected server-enforced
// cap. Keep explicit review for warnings or estimates outside that allowance.
const reviewedBudgets = new Map<string, string>();
function budgetIdentity(preview: ReturnType<typeof parseManagedAdmission>) {
  return JSON.stringify([
    preview.unit,
    preview.teamId,
    preview.walletId,
    preview.tariffVersion,
    preview.maxSpendMicrocredits,
  ]);
}
export function rememberManagedBudget(scope: string, raw: unknown) {
  reviewedBudgets.set(scope, budgetIdentity(parseManagedAdmission(raw)));
}
export function canUseManagedBudget(raw: unknown, scope?: string): boolean {
  const preview = parseManagedAdmission(raw);
  if (preview.unit === "raw_tokens") return true;
  if (
    scope &&
    reviewedBudgets.get(scope) === budgetIdentity(preview) &&
    BigInt(preview.estimatedMinMicrocredits!) <=
      BigInt(preview.maxSpendMicrocredits!) &&
    BigInt(preview.estimatedMinMicrocredits!) <=
      BigInt(preview.authorizedMicrocredits!) &&
    !preview.warnings.some((code) =>
      ["insufficient_credits", "member_limit", "run_budget_paused"].includes(
        code,
      ),
    )
  )
    return true;
  if (
    preview.warnings.some((code) =>
      ["insufficient_credits", "member_limit", "run_budget_paused"].includes(
        code,
      ),
    )
  )
    return false;
  return (
    BigInt(preview.estimatedMinMicrocredits!) <=
      BigInt(preview.maxSpendMicrocredits!) &&
    BigInt(preview.estimatedMinMicrocredits!) <=
      BigInt(preview.authorizedMicrocredits!)
  );
}

export async function confirmManagedAdmission(raw: unknown): Promise<void> {
  const preview = parseManagedAdmission(raw);
  const amount = (value: string | null) =>
    value === null ? "نامشخص" : creditText(value);
  const detail =
    preview.unit === "credits"
      ? `منبع مالی: ${preview.teamId ? "حساب تیم" : "حساب شخصی"}\nاعتبار قابل مصرف: ${amount(preview.availableMicrocredits)}\nرزرو: ${amount(preview.reservedMicrocredits)}\nمجاز برای شما: ${amount(preview.authorizedMicrocredits)}\nسهم باقی‌مانده: ${preview.memberRemainingMicrocredits === null ? "بدون سقف فردی" : amount(preview.memberRemainingMicrocredits)}\nبرآورد فراخوانی بعدی: ${amount(preview.estimatedMinMicrocredits)} تا ${amount(preview.estimatedMaxMicrocredits)} اعتبار\nسقف کل کار: ${amount(preview.maxSpendMicrocredits)} اعتبار`
      : `منبع مالی: ${preview.fundingKind === "welcome" ? "هدیهٔ شروع کار" : "اشتراک توکن خام"}\nسقف و تخمین اعتباری برای این منبع اعمال نمی‌شود.`;
  const response = await dialog.showMessageBox({
    type: "question",
    buttons: ["لغو", "تأیید و اجرا"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    message: "پیش‌نمایش هزینهٔ این درخواست",
    detail: `${detail}\n${preview.warnings.map((code) => budgetMessages[code] || code).join("\n")}\nآستانهٔ هشدار: ${preview.warningPolicy.percent}٪ · ${preview.warningPolicy.version}\nتسک ممکن است چند فراخوانی مدل نیاز داشته باشد؛ برآورد مرحلهٔ بعد، قیمت قطعی کل تسک نیست. رسیدن به سقف هزینه، اجرا را برای تصمیم شما متوقف می‌کند. رزرو و تخمین هزینهٔ قطعی نیستند. استدلال بخشی از خروجی است. سقف کار یکجا رزرو نمی‌شود.`,
  });
  if (response.response !== 1)
    throw new charehError(
      "اجرای درخواست لغو شد.",
      charehErrorKind.UserCancelled,
    );
}
