import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ipc } from "@/ipc/types";

export function CodexSubscriptionConnection() {
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof ipc.codexSubscription.getStatus>>>();
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setStatus(await ipc.codexSubscription.getStatus());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connect = async () => {
    setBusy(true);
    try {
      await ipc.codexSubscription.startLogin();
      window.setTimeout(() => void refresh(), 2_000);
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return (
      <p className="text-sm text-muted-foreground">
        در حال بررسی اتصال ChatGPT…
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-border/60 p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-medium">اتصال ChatGPT Plus / Codex</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {status.authenticated
              ? `متصل${status.email ? ` با حساب ${status.email}` : ""}${status.planType ? ` · ${status.planType}` : ""}`
              : (status.error ??
                "بدون نیاز به کلید API از اشتراک ChatGPT خود استفاده کنید.")}
          </p>
        </div>
        {status.authenticated ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await ipc.codexSubscription.logout();
                await refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            قطع اتصال
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => void connect()}>
            {busy ? "در حال باز کردن ChatGPT…" : "اتصال به ChatGPT"}
          </Button>
        )}
      </div>
    </div>
  );
}
