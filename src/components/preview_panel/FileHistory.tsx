import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  Clock3,
  FileCode2,
  History,
  Loader2,
  RotateCcw,
  WrapText,
} from "lucide-react";
import { ipc } from "@/ipc/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";

export function FileHistory({
  appId,
  filePath,
  onRestore,
}: {
  appId: number;
  filePath: string;
  onRestore: (content: string) => void;
}) {
  const { i18n } = useTranslation();
  const fa = i18n.language?.startsWith("fa") ?? false;
  const label = (persian: string, english: string) => (fa ? persian : english);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [wrap, setWrap] = useState(false);
  const versions = useQuery({
    queryKey: queryKeys.appFiles.history({ appId, filePath }),
    queryFn: () => ipc.app.listFileHistory({ appId, filePath }),
    enabled: open,
    staleTime: 0,
  });
  const selectedVersion =
    versions.data?.find((version) => version.id === selected) ??
    versions.data?.[0];
  const versionId = selectedVersion?.id ?? null;
  const snapshot = useQuery({
    queryKey: queryKeys.appFiles.historyVersion({ appId, filePath, versionId }),
    queryFn: () =>
      ipc.app.readFileHistory({ appId, filePath, versionId: versionId! }),
    enabled:
      open && versionId !== null && !versions.isFetching && !versions.isError,
    staleTime: 0,
  });
  const ready =
    versionId !== null &&
    snapshot.data !== undefined &&
    !snapshot.isFetching &&
    !snapshot.isError &&
    !versions.isFetching &&
    !versions.isError;
  const title = label("تاریخچه محلی فایل", "Local file history");
  const lineCount = snapshot.data?.split("\n").length ?? 0;
  const formatDate = (date: number) =>
    new Date(date).toLocaleString(i18n.language);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setSelected(null);
          setOpen(true);
        }}
        title={title}
        aria-label={title}
      >
        <History size={14} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="flex h-[min(760px,calc(100dvh-2rem))] w-[calc(100vw-2rem)] min-w-0 max-w-none flex-col gap-0 overflow-hidden rounded-xl p-0 shadow-2xl sm:max-w-6xl"
          dir={fa ? "rtl" : "ltr"}
        >
          <header className="shrink-0 border-b px-5 py-4 pe-12 sm:px-6 sm:pe-14">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-muted/60 text-muted-foreground">
                <History size={20} />
              </div>
              <div className="min-w-0 space-y-1.5">
                <DialogTitle className="text-base leading-6">
                  {title}
                </DialogTitle>
                <DialogDescription className="text-xs leading-5">
                  {label(
                    "نسخه‌های ذخیره‌شده را مرور کنید و نسخه دلخواه را به ادیتور برگردانید.",
                    "Browse saved versions and restore one into the editor.",
                  )}
                </DialogDescription>
              </div>
            </div>
            <div className="mt-3 flex min-w-0 items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-muted-foreground">
              <FileCode2 size={14} className="shrink-0" />
              <span
                dir="ltr"
                title={filePath}
                className="min-w-0 truncate font-mono text-xs"
              >
                {filePath}
              </span>
            </div>
          </header>
          <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(100px,30%)_minmax(0,1fr)] overflow-hidden sm:grid-cols-[240px_minmax(0,1fr)] sm:grid-rows-1">
            <aside
              aria-label={label("نسخه‌های ذخیره‌شده", "Saved versions")}
              className="flex min-h-0 min-w-0 flex-col overflow-hidden border-b bg-muted/20 sm:border-b-0 sm:border-e"
            >
              <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
                <h3 className="text-xs font-semibold">
                  {label("نسخه‌های ذخیره‌شده", "Saved versions")}
                </h3>
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                  {versions.data?.length ?? 0}
                </span>
              </div>
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-on-hover"
                aria-busy={versions.isFetching}
              >
                {versions.isPending ? (
                  <div
                    role="status"
                    className="flex items-center justify-center gap-2 p-5 text-xs text-muted-foreground"
                  >
                    <Loader2 size={16} className="animate-spin" />
                    {label("در حال بارگذاری…", "Loading…")}
                  </div>
                ) : versions.isError ? (
                  <div className="space-y-3 p-3">
                    <p
                      role="alert"
                      className="break-words text-xs text-destructive"
                    >
                      {label(
                        "دریافت تاریخچه انجام نشد.",
                        "Could not load history.",
                      )}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void versions.refetch()}
                    >
                      {label("تلاش دوباره", "Retry")}
                    </Button>
                  </div>
                ) : versions.data?.length === 0 ? (
                  <p className="p-3 text-xs leading-6 text-muted-foreground">
                    {label(
                      "پس از ذخیره فایل، نسخه‌های آن اینجا نمایش داده می‌شوند.",
                      "Versions will appear here after you save this file.",
                    )}
                  </p>
                ) : (
                  versions.data?.map((version, index) => (
                    <button
                      type="button"
                      key={version.id}
                      aria-pressed={versionId === version.id}
                      aria-label={formatDate(version.createdAt)}
                      onClick={() => setSelected(version.id)}
                      className={cn(
                        "mb-1 flex w-full min-w-0 items-start gap-2.5 rounded-lg border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        versionId === version.id
                          ? "border-primary/25 bg-primary/8 text-foreground"
                          : "border-transparent text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <Clock3 size={15} className="mt-0.5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium">
                          {new Date(version.createdAt).toLocaleDateString(
                            i18n.language,
                            { year: "numeric", month: "short", day: "numeric" },
                          )}
                        </span>
                        <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                          {new Date(version.createdAt).toLocaleTimeString(
                            i18n.language,
                          )}
                        </span>
                        {index === 0 && (
                          <span className="mt-2 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {label("آخرین ذخیره", "Latest save")}
                          </span>
                        )}
                      </span>
                      {versionId === version.id && (
                        <Check
                          size={14}
                          className="mt-0.5 shrink-0 text-primary"
                        />
                      )}
                    </button>
                  ))
                )}
              </div>
              <p className="hidden shrink-0 border-t px-4 py-3 text-[11px] leading-5 text-muted-foreground sm:block">
                {label(
                  "۵۰ نسخه آخر · فایل‌های تا ۱ مگابایت",
                  "Last 50 versions · Files up to 1 MiB",
                )}
              </p>
            </aside>
            <section
              aria-label={label("پیش‌نمایش نسخه", "Version preview")}
              className="flex min-h-0 min-w-0 flex-col overflow-hidden"
            >
              <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
                <div className="min-w-0">
                  <h3 className="text-xs font-medium">
                    {label("پیش‌نمایش نسخه", "Version preview")}
                  </h3>
                  {selectedVersion && (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {formatDate(selectedVersion.createdAt)}
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant={wrap ? "secondary" : "ghost"}
                  aria-pressed={wrap}
                  aria-label={label("شکستن خطوط طولانی", "Wrap long lines")}
                  title={label("شکستن خطوط طولانی", "Wrap long lines")}
                  onClick={() => setWrap(!wrap)}
                  className="size-8 shrink-0 p-0"
                >
                  <WrapText size={15} />
                </Button>
              </div>
              {versionId && !versions.isError ? (
                snapshot.isError ? (
                  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6 text-center">
                    <AlertCircle size={28} className="text-destructive" />
                    <p role="alert" className="text-sm">
                      {label(
                        "بارگذاری این نسخه انجام نشد.",
                        "Could not load this version.",
                      )}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void snapshot.refetch()}
                    >
                      {label("تلاش دوباره", "Retry")}
                    </Button>
                  </div>
                ) : !ready ? (
                  <div
                    role="status"
                    className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
                  >
                    <Loader2 size={18} className="animate-spin" />
                    {label("در حال بارگذاری نسخه…", "Loading version…")}
                  </div>
                ) : (
                  <>
                    <div
                      data-testid="history-code-scroll"
                      dir="ltr"
                      tabIndex={0}
                      aria-label={label(
                        "محتوای نسخه ذخیره‌شده",
                        "Saved version contents",
                      )}
                      className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-muted/10 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <pre
                        className={cn(
                          "m-0 min-h-full p-4 font-mono text-xs leading-6 text-foreground",
                          wrap
                            ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                            : "w-max min-w-full whitespace-pre",
                        )}
                      >
                        <code>
                          {snapshot.data === "" ? " " : snapshot.data}
                        </code>
                      </pre>
                    </div>
                    <div className="flex shrink-0 items-center justify-between border-t bg-muted/20 px-4 py-1.5 text-[11px] text-muted-foreground">
                      <span>{label("فقط خواندنی", "Read only")}</span>
                      <span>
                        {lineCount.toLocaleString(i18n.language)}{" "}
                        {label("خط", "lines")}
                      </span>
                    </div>
                  </>
                )
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6 text-center text-muted-foreground">
                  <FileCode2 size={36} strokeWidth={1.25} />
                  <p className="text-sm">
                    {label(
                      "نسخه‌ای برای پیش‌نمایش وجود ندارد",
                      "No version to preview",
                    )}
                  </p>
                  <p className="max-w-xs text-xs leading-5">
                    {label(
                      "تاریخچه با ذخیره فایل در ادیتور ساخته می‌شود و به Commit نیاز ندارد.",
                      "History starts when you save in the editor. No commit is needed.",
                    )}
                  </p>
                </div>
              )}
            </section>
          </div>
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-muted/15 px-5 py-3 sm:px-6">
            <p className="min-w-0 flex-1 basis-48 text-xs leading-5 text-muted-foreground">
              {label(
                "نسخه بازیابی‌شده را در ادیتور بررسی و سپس ذخیره کنید.",
                "Review the restored version in the editor, then save to apply.",
              )}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                {label("انصراف", "Cancel")}
              </Button>
              <Button
                disabled={!ready}
                onClick={() => {
                  if (!ready || snapshot.data === undefined) return;
                  onRestore(snapshot.data);
                  setOpen(false);
                }}
              >
                <RotateCcw size={14} />
                {label("بازیابی در ادیتور", "Restore into editor")}
              </Button>
            </div>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}
