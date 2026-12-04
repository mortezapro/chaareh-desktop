import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronRight,
  CircleDot,
  Loader2,
  Sparkles,
  Square,
  X,
} from "lucide-react";

import type { TestRecorderController } from "@/hooks/useTestRecorder";
import { cn } from "@/lib/utils";
import { RecordedStepsList } from "./RecordedStepsList";
import { RecordingCodePreview } from "./RecordingCodePreview";

/**
 * Quiet actions in the recording banner. The banner has a tinted surface of its
 * own, so the hover fill is a deeper tint of it — a neutral `bg-muted` would read
 * as a control pasted on top rather than part of it.
 */
const SECONDARY_BUTTON_CLASSES =
  "rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-purple-100/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40 dark:hover:bg-purple-900/40";

const ICON_BUTTON_CLASSES =
  "relative flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors before:absolute before:-inset-2 hover:bg-purple-100/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40 dark:hover:bg-purple-900/40";

const PRIMARY_BUTTON_CLASSES =
  "flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-purple-700 disabled:opacity-60";

/** Ties the disclosure button to the section it opens, for screen readers. */
const DETAILS_ID = "preview-recording-details";

const PROGRESS_LABELS: Record<string, string> = {
  "Waiting for a previous app operation to finish…":
    "در انتظار پایان عملیات قبلی برنامه…",
  "Setting up an isolated recording environment…":
    "در حال آماده‌سازی محیط جداگانه برای ثبت مراحل…",
  "Setting up isolated test environment…": "در حال آماده‌سازی محیط جداگانه تست…",
  "Starting the app against the isolated test database…":
    "در حال اجرای برنامه با پایگاه داده جداگانه تست…",
  "Creating an isolated test user…": "در حال ساخت کاربر مخصوص تست…",
  "Signing in the test user…": "در حال ورود کاربر تست…",
  "Clearing the preview's cookies and local storage so the recording starts signed out…":
    "در حال پاک‌سازی کوکی‌ها و ذخیره‌سازی محلی پیش‌نمایش برای شروع بدون ورود به حساب…",
  "Couldn't prepare test sign-in — continuing without authentication.":
    "ورود کاربر تست آماده نشد؛ ثبت مراحل بدون ورود به حساب ادامه می‌یابد.",
};

function localizeRecordingProgress(progress?: string) {
  if (!progress) return undefined;
  return progress
    .split("\n")
    .map((line) => PROGRESS_LABELS[line.trim()] ?? line)
    .join("\n");
}

/** Status line for the recorder's non-interactive (spinner) phases. */
export function recordingStatusMessage(
  recorder: TestRecorderController,
): string {
  switch (recorder.phase) {
    case "finishing":
      return "در حال نهایی‌سازی مراحل ثبت‌شده…";
    case "stopping":
      return "در حال پاک‌سازی محیط تست…";
    case "authenticating":
      return (
        localizeRecordingProgress(recorder.progress) ?? "در حال ورود کاربر تست…"
      );
    default:
      return (
        localizeRecordingProgress(recorder.progress) ??
        "در حال آماده‌سازی محیط تست…"
      );
  }
}

/**
 * The recorder's whole presence in the preview: one banner, every phase.
 *
 * Deliberately a single surface — status line, live code, recorded steps and any
 * warning all sit on the same tint inside one border, or they read as a stack of
 * unrelated alerts wedged between the toolbar and the app. Live code sits in
 * the recording row; only the longer post-recording step list expands below it.
 */
export function RecordingBanner({
  recorder,
  onGenerateAssertions,
}: {
  recorder: TestRecorderController;
  /** Hand the recorded steps to the agent for the test proposal. */
  onGenerateAssertions: () => void;
}) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  // Each phase opens showing its details: a bar collapsed while recording still
  // opens on the review, the one part the user is asked to actually read.
  //
  // Keyed on the displayed draft as well as the phase. This bar is mounted once
  // and re-pointed at whichever app is selected, so switching between two apps
  // that both have parked reviews changes everything on screen without changing
  // `phase` — leaving a Discard armed on the first app pointed at the second
  // one's recording, one click from deleting it.
  useEffect(() => {
    setIsExpanded(true);
    // A confirm armed in one phase must not still be armed in the next.
    setConfirmingDiscard(false);
  }, [recorder.phase, recorder.draft?.draftId]);

  const details: ReactNode =
    recorder.phase === "reviewing" ? (
      <RecordedStepsList steps={recorder.draftSteps} />
    ) : null;

  // The status line is split into the label the disclosure toggles and the rest
  // of the row (metadata plus this phase's actions), which stays clickable.
  let leadingAction: ReactNode = null;
  let label: ReactNode;
  let rest: ReactNode = null;

  if (recorder.isRecording) {
    leadingAction = (
      <button
        type="button"
        onClick={() => void recorder.cancelRecording()}
        aria-label="لغو ثبت"
        title="لغو ثبت"
        data-testid="preview-recording-cancel-button"
        className={ICON_BUTTON_CLASSES}
      >
        <X size={14} />
      </button>
    );
    label = (
      <span className="flex min-w-0 items-center gap-2 overflow-hidden">
        <span className="flex shrink-0 items-center gap-1.5 font-medium text-purple-700 dark:text-purple-300">
          <CircleDot size={14} className="animate-pulse" />
          در حال ثبت مراحل
        </span>
        <span
          className="shrink-0 text-muted-foreground"
          data-testid="preview-recording-step-count"
        >
          {recorder.entryCount.toLocaleString("fa-IR")} مرحله
        </span>
        {recorder.isolation &&
          recorder.isolation.mode !== "none" &&
          recorder.auth?.mode === "none" && (
            <span
              className="shrink-0 rounded bg-purple-100 px-1.5 py-0.5 text-xs text-muted-foreground dark:bg-purple-900/40"
              data-testid="preview-recording-signed-out-badge"
            >
              بدون ورود به حساب
            </span>
          )}
      </span>
    );
    rest = (
      <>
        <RecordingCodePreview
          steps={recorder.steps}
          className="col-span-3 row-start-2 @xl:col-span-1 @xl:col-start-3 @xl:row-start-1"
        />
        <button
          type="button"
          onClick={() => void recorder.stopAndReview("")}
          data-testid="preview-recording-stop-button"
          className={cn(
            PRIMARY_BUTTON_CLASSES,
            "col-start-3 row-start-1 @xl:col-start-4",
          )}
        >
          <Square size={12} /> پایان ثبت و بازبینی
        </button>
      </>
    );
  } else if (recorder.phase === "reviewing") {
    // Unnamed until the AI proposes a name from what was recorded.
    const named = Boolean(recorder.draft?.testName);
    label = (
      <span
        className={cn(
          "min-w-0 truncate font-medium",
          named ? "text-foreground" : "text-muted-foreground italic",
        )}
        data-testid="preview-recording-review-title"
      >
        {recorder.draft
          ? recorder.draft.testName?.trim() || "تست بدون نام"
          : ""}
      </span>
    );
    rest = (
      <>
        <span
          className={cn(
            "flex items-center gap-1.5",
            recorder.awaitingAssertions
              ? "text-purple-700 dark:text-purple-300"
              : "text-muted-foreground",
          )}
          // This line changes on its own when the agent's card arrives, fails,
          // or is cancelled. The region has to be present *before* it changes,
          // or a screen reader announces the wait starting and nothing after —
          // never that it finished.
          role="status"
          data-testid="preview-recording-review-status"
        >
          {recorder.awaitingAssertions ? (
            <>
              <Loader2 size={13} className="animate-spin" />
              هوش مصنوعی در حال پیشنهاد شرط‌های بررسی تست است…
            </>
          ) : (
            <>
              {recorder.draftSteps.length.toLocaleString("fa-IR")} مرحله ثبت
              شده؛ هنوز ذخیره نشده است
            </>
          )}
        </span>
        {/* The one way forward: the AI turns the recording into a proposed test
            — a name, the steps, and the assertions — which the user approves in
            the chat card. That approval is what writes the file. */}
        <button
          onClick={onGenerateAssertions}
          data-testid="preview-recording-generate-assertions-button"
          className={cn(PRIMARY_BUTTON_CLASSES, "ml-auto")}
        >
          <Sparkles size={12} />{" "}
          {recorder.awaitingAssertions
            ? "درخواست دوباره"
            : "پیشنهاد تست با هوش مصنوعی"}
        </button>
        {/* Two-step, because this is the only copy: nothing has been written to
            disk, the entries buffer was dropped when the session stopped, and
            the parked draft dies with it — a mis-click throws away a flow the
            user may have spent minutes performing, with no undo. An inline
            confirm rather than a dialog: the bar is already the decision
            surface, and a modal over the preview for one button is heavier than
            the action deserves. */}
        {confirmingDiscard ? (
          // "Keep" holds the slot the X occupied, and Discard sits beside it,
          // so the pointer that armed this is not already over the destructive
          // button — an accidental double-click keeps the recording. Focus
          // leaving the pair disarms it too: without an escape the confirm
          // stayed armed for the rest of the review, since the phase-change
          // effect that resets it never fires while reviewing.
          <span
            className="flex items-center gap-1"
            onBlur={(e) => {
              if (e.currentTarget.contains(e.relatedTarget)) return;
              setConfirmingDiscard(false);
            }}
          >
            <button
              onClick={() => void recorder.discardDraft()}
              data-testid="preview-recording-discard-confirm-button"
              className={cn(
                SECONDARY_BUTTON_CLASSES,
                "font-medium text-red-700 hover:bg-red-100 hover:text-red-800 dark:text-red-300 dark:hover:bg-red-900/40",
              )}
            >
              {recorder.draftSteps.length.toLocaleString("fa-IR")} مرحله حذف
              شود؟
            </button>
            <button
              onClick={() => setConfirmingDiscard(false)}
              data-testid="preview-recording-discard-cancel-button"
              className={cn(SECONDARY_BUTTON_CLASSES, "font-medium")}
            >
              نگه داشتن
            </button>
          </span>
        ) : (
          <button
            onClick={() => setConfirmingDiscard(true)}
            aria-label="دور انداختن این ثبت"
            title="دور انداختن این ثبت"
            data-testid="preview-recording-discard-button"
            className={cn(SECONDARY_BUTTON_CLASSES, "flex items-center px-1.5")}
          >
            <X size={14} />
          </button>
        )}
      </>
    );
  } else {
    label = (
      // Deliberately NOT a live region. The setup overlay covers exactly these
      // phases and announces this same line, followed by what to do about it —
      // two live regions carrying identical text announce it twice.
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Loader2 size={14} className="animate-spin" />
        {recordingStatusMessage(recorder)}
      </span>
    );
    // Setup can legitimately wait indefinitely: `startRecording` only resolves
    // once it holds the app's lock, and the handler itself reports "waiting for
    // a previous app operation to finish". Without this the user is left with a
    // dimmed, click-swallowing preview, a disabled record button and no way out
    // short of the 30-minute session cap. Not offered for the teardown phases —
    // they are already ending, and a second stop has nothing to act on.
    if (recorder.phase === "starting" || recorder.phase === "authenticating") {
      rest = (
        <button
          onClick={() => void recorder.cancelRecording()}
          data-testid="preview-recording-setup-cancel-button"
          className={cn(SECONDARY_BUTTON_CLASSES, "ml-auto")}
        >
          لغو
        </button>
      );
    }
  }

  return (
    <div
      dir="rtl"
      className="@container border-b border-purple-200/70 bg-purple-50/70 dark:border-purple-900/50 dark:bg-purple-950/25"
      data-testid="preview-recording-bar"
    >
      <div
        className={cn(
          "items-center px-3 py-2 text-sm",
          recorder.isRecording
            ? "grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 @xl:grid-cols-[auto_auto_minmax(0,1fr)_auto]"
            : "flex flex-wrap gap-2",
        )}
        data-testid="preview-recording-status-row"
      >
        {leadingAction}
        {details ? (
          <button
            type="button"
            onClick={() => setIsExpanded((expanded) => !expanded)}
            aria-expanded={isExpanded}
            aria-controls={DETAILS_ID}
            aria-label={`${isExpanded ? "پنهان کردن" : "نمایش"} گام‌های ضبط‌شده`}
            title={`${isExpanded ? "پنهان کردن" : "نمایش"} گام‌های ضبط‌شده`}
            data-testid="preview-recording-details-toggle"
            className="-ml-1 flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-purple-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/40 dark:hover:bg-purple-900/40"
          >
            <ChevronRight
              size={13}
              className={cn(
                "shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                isExpanded && "rotate-90",
              )}
            />
            {label}
          </button>
        ) : (
          label
        )}
        {rest}
      </div>

      {recorder.warning && (
        <p
          className="px-3 pb-2 text-xs text-amber-700 dark:text-amber-400"
          data-testid="preview-recording-warning"
        >
          {recorder.warning}
        </p>
      )}

      {details && isExpanded && (
        <div
          id={DETAILS_ID}
          className="border-t border-purple-200/60 dark:border-purple-900/40"
        >
          {details}
        </div>
      )}
    </div>
  );
}
