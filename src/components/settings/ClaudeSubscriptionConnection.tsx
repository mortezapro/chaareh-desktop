import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ipc } from "@/ipc/types";
import { useTranslation } from "react-i18next";

export function ClaudeSubscriptionConnection() {
  const { t } = useTranslation("settings");
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof ipc.claudeSubscription.getStatus>>>();
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const nextStatus = await ipc.claudeSubscription.getStatus();
    setStatus(nextStatus);
    return nextStatus;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="rounded-lg border border-border/60 p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-medium">{t("ai.claudeSubscription.title")}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {status?.authenticated
              ? t("ai.claudeSubscription.connected")
              : (status?.error ?? t("ai.claudeSubscription.signedOut"))}
          </p>
        </div>
        {status?.authenticated ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await ipc.claudeSubscription.logout();
                await refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("ai.claudeSubscription.disconnect")}
          </Button>
        ) : (
          <Button
            disabled={busy || status?.available === false}
            onClick={async () => {
              setBusy(true);
              try {
                await ipc.claudeSubscription.startLogin();
                // Claude Code completes OAuth in the user's browser. Polling the
                // CLI-owned status lets this surface update without reading any
                // credential or asking the user to restart the app.
                for (let attempt = 0; attempt < 90; attempt += 1) {
                  await new Promise((resolve) =>
                    window.setTimeout(resolve, 2_000),
                  );
                  if ((await refresh()).authenticated) break;
                }
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy
              ? t("ai.claudeSubscription.opening")
              : t("ai.claudeSubscription.connect")}
          </Button>
        )}
      </div>
    </div>
  );
}
