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

interface RecordingStorageWarningDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContinue: () => void;
}

/**
 * Confirmation shown before a recording session starts.
 *
 * Setup clears the preview's cookies and local storage so the recording begins
 * from the signed-out state the generated spec replays from. That is the same
 * browser session the user's own preview uses, so it also drops whatever they
 * had built up there — their preview login, anything the app persisted locally
 * — with no undo. Asking first is the difference between a documented step and
 * a surprise.
 *
 * The copy names other running previews too, because the cookie half of that
 * clear cannot be narrowed to one preview: cookies aren't port-scoped, so every
 * `localhost` preview sharing this browser session is signed out with it (see
 * `clearPreviewStorage`). Consent has to cover what actually happens.
 */
export function RecordingStorageWarningDialog({
  open,
  onOpenChange,
  onContinue,
}: RecordingStorageWarningDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="recording-storage-warning-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>
            ضبط را از یک محیط کاملاً تازه شروع می‌کنید؟
          </AlertDialogTitle>
          <AlertDialogDescription>
            ضبط با مرورگری خارج‌شده از حساب شروع می‌شود؛ بنابراین ابتدا کوکی‌ها و
            فضای ذخیره‌سازی محلی پیش‌نمایش پاک می‌شوند. از پیش‌نمایش خارج می‌شوید و
            هر چیزی که برنامه در آن ذخیره کرده باشد از بین می‌رود. کوکی‌ها مخصوص
            یک پیش‌نمایش نیستند، پس از هر برنامهٔ دیگری که در حال اجراست نیز خارج
            می‌شوید. کد و پایگاه‌دادهٔ برنامهٔ شما دست‌نخورده باقی می‌مانند.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>لغو</AlertDialogCancel>
          <AlertDialogAction
            onClick={onContinue}
            data-testid="recording-storage-warning-continue"
          >
            پاک‌سازی و شروع ضبط
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
