import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface AgentModeRequiredDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContinue: () => void;
  action: "generate" | "fix" | "assertions";
}

const DESCRIPTIONS: Record<AgentModeRequiredDialogProps["action"], string> = {
  generate:
    "برای ساخت تست خودکار از حالت عامل استفاده می‌شود. عامل می‌تواند برنامه را بررسی کند، تست بنویسد، آن را اجرا کند و خطاها را برطرف کند. با ادامه، درخواست در حالت عامل ارسال می‌شود.",
  fix: "برای رفع خطای تست از حالت عامل استفاده می‌شود. عامل می‌تواند فایل‌ها را ویرایش کند و با اجرای تست‌ها نتیجه را بررسی کند. با ادامه، درخواست در حالت عامل ارسال می‌شود.",
  assertions:
    "عامل برای مراحل ثبت‌شده یک نام و شرط‌های بررسی پیشنهاد می‌دهد. شما پیشنهاد را بازبینی و تأیید می‌کنید و سپس فایل تست ساخته می‌شود. با ادامه، درخواست در حالت عامل ارسال می‌شود.",
};

/**
 * Confirmation shown when the user triggers "Generate test" / "Fix with AI" /
 * "Generate test proposal" while the current chat isn't in Agent mode. All three
 * run in Agent mode (they read the app and write files), so Continue sends the
 * request in Agent mode regardless of the chat's current mode.
 */
export function AgentModeRequiredDialog({
  open,
  onOpenChange,
  onContinue,
  action,
}: AgentModeRequiredDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="agent-mode-required-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>به حالت عامل تغییر می‌دهید؟</AlertDialogTitle>
          <AlertDialogDescription>
            {DESCRIPTIONS[action]}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>لغو</AlertDialogCancel>
          <AlertDialogAction
            onClick={onContinue}
            data-testid="agent-mode-continue"
          >
            ادامه در حالت عامل
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
