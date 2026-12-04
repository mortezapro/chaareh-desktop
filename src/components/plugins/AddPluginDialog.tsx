import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMcp, type Transport } from "@/hooks/useMcp";
import type { McpServer } from "@/ipc/types";
import { ipc } from "@/ipc/types";
import { DEFAULT_OAUTH_CALLBACK_PORT } from "@/ipc/types/mcp";
import { showError, showInfo, showSuccess } from "@/lib/toast";
import { useDeepLink } from "@/contexts/DeepLinkContext";
import { AddMcpServerDeepLinkData } from "@/ipc/deep_link_data";
import { OauthPlaintextStorageAlert } from "./OauthPlaintextStorageAlert";
import { useTranslation } from "react-i18next";

export function useOauthCallbackPort() {
  // Falls back to the default port on probe failure so the UI
  // doesn't show "…" forever; the OAuth flow uses the same default.
  // The port stays stable while the form is open so the redirect-URI
  // hint matches the value saved on submit -- the user may register it
  // at their provider mid-form. A taken port surfaces on bind instead.
  const callbackPortQuery = useQuery({
    queryKey: ["mcp", "callbackPort"],
    queryFn: () =>
      ipc.mcp
        .probeCallbackPort()
        .then((r) => r.port)
        .catch(() => DEFAULT_OAUTH_CALLBACK_PORT),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  return callbackPortQuery.data ?? null;
}

export function useOauthStorageEncrypted() {
  // Assume encrypted on probe failure — a false-positive banner is
  // worse than going silent on a transient IPC hiccup.
  const oauthStorageEncryptedQuery = useQuery({
    queryKey: ["mcp", "isOauthStorageEncrypted"],
    queryFn: () =>
      ipc.mcp
        .isOauthStorageEncrypted()
        .then((r) => r.available)
        .catch(() => true),
    staleTime: 5 * 60 * 1000,
  });
  return oauthStorageEncryptedQuery.data ?? null;
}

export function AddPluginDialog({
  open,
  onOpenChange,
  onServerCreated,
  onOpenSettings,
}: {
  onOpenSettings?: (serverId: number) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Invoked after a successful create so the caller can kick off the
  // OAuth flow (or a probe) and surface feedback on the new card.
  onServerCreated: (
    created: McpServer,
    opts: { wantsOAuth: boolean },
  ) => Promise<void>;
}) {
  const { t } = useTranslation("home");
  const { createServer } = useMcp();
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<Transport>("stdio");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState<string>("");
  const [url, setUrl] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [oauthEnabled, setOauthEnabled] = useState(true);
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [oauthScope, setOauthScope] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  const callbackPort = useOauthCallbackPort();
  const oauthStorageEncrypted = useOauthStorageEncrypted();

  const { lastDeepLink, clearLastDeepLink } = useDeepLink();
  useEffect(() => {
    if (lastDeepLink?.type === "add-mcp-server") {
      const deepLink = lastDeepLink as AddMcpServerDeepLinkData;
      const payload = deepLink.payload;
      showInfo(t("pages.plugins.added", { name: payload.name }));
      setName(payload.name);
      setTransport(payload.config.type);
      if (payload.config.type === "stdio") {
        const [command, ...args] = payload.config.command.split(" ");
        setCommand(command);
        setArgs(args.join(" "));
      } else {
        setUrl(payload.config.url);
      }
      clearLastDeepLink();
    }
  }, [lastDeepLink?.timestamp]);

  const onCreate = async () => {
    if (isAdding) return;
    setIsAdding(true);
    try {
      await runOnCreate();
    } finally {
      setIsAdding(false);
    }
  };

  const runOnCreate = async () => {
    if (transport === "stdio" && !command.trim()) {
      showError(t("pages.plugins.commandRequired"));
      return;
    }
    if (transport === "http") {
      const trimmedUrl = url.trim();
      if (!trimmedUrl) {
        showError(t("pages.plugins.urlRequired"));
        return;
      }
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          showError(t("pages.plugins.urlProtocol"));
          return;
        }
      } catch {
        showError(t("pages.plugins.invalidUrl", { url: trimmedUrl }));
        return;
      }
    }
    const parsedArgs = (() => {
      const trimmed = args.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith("[")) {
        try {
          const arr = JSON.parse(trimmed);
          return Array.isArray(arr) && arr.every((x) => typeof x === "string")
            ? (arr as string[])
            : null;
        } catch {
          // fall through
        }
      }
      return trimmed.split(" ").filter(Boolean);
    })();
    const wantsOAuth = oauthEnabled && transport === "http";
    const created = await createServer({
      name,
      transport,
      command: command || null,
      args: parsedArgs,
      url: url || null,
      enabled,
      oauthEnabled: wantsOAuth,
      // Skip OAuth fields if the user turned the toggle off — no
      // stray client secret in the DB (especially not as plaintext).
      oauthClientId: wantsOAuth ? oauthClientId.trim() || null : null,
      oauthClientSecret: wantsOAuth ? oauthClientSecret.trim() || null : null,
      oauthScope: wantsOAuth ? oauthScope.trim() || null : null,
      oauthCallbackPort:
        wantsOAuth && typeof callbackPort === "number" ? callbackPort : null,
    });
    setName("");
    setTransport("stdio");
    setCommand("");
    setArgs("");
    setUrl("");
    setEnabled(true);
    setOauthEnabled(true);
    setOauthClientId("");
    setOauthClientSecret("");
    setOauthScope("");
    onOpenChange(false);

    if (!created) return;

    // Land on the new server's page: a stdio server usually still
    // needs env vars, an http one headers, and an OAuth connect shows
    // its progress there. The form gives no way to tell which of those
    // apply, so go there either way.
    onOpenSettings?.(created.id);

    if (transport === "http") {
      // Not awaited: the connect runs while the user is already on the
      // detail page, which reports its own progress. Connect state
      // lives in shared atoms, so navigating can't lose it.
      void onServerCreated(created, { wantsOAuth });
    } else {
      // Only stdio needs a toast; an http server reports itself
      // through the connect flow above.
      showSuccess(t("pages.plugins.added", { name: created.name }));
    }
  };

  // Surface the no-keyring warning as soon as the user is about to
  // commit an OAuth secret (form has HTTP + OAuth toggle on), not
  // only after a server already exists.
  const willPersistOauthSecret =
    transport === "http" && oauthEnabled && oauthClientSecret.trim().length > 0;
  const showPlaintextBanner =
    oauthStorageEncrypted === false && willPersistOauthSecret;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("pages.plugins.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("pages.plugins.addDescription")}
          </DialogDescription>
        </DialogHeader>
        {showPlaintextBanner && <OauthPlaintextStorageAlert />}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>{t("pages.plugins.name")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="سرور ابزار من"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mcp-transport-select">
                {t("pages.plugins.transport")}
              </Label>
              <select
                id="mcp-transport-select"
                data-testid="mcp-transport-select"
                value={transport}
                onChange={(e) => setTransport(e.target.value as Transport)}
                className="w-full h-9 rounded-md border border-input bg-background text-foreground px-3 text-sm"
              >
                <option value="stdio">ورودی و خروجی استاندارد</option>
                <option value="http">وب</option>
              </select>
            </div>
            {transport === "stdio" && (
              <>
                <div className="space-y-2">
                  <Label>{t("pages.plugins.command")}</Label>
                  <Input
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    placeholder="node"
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("pages.plugins.arguments")}</Label>
                  <Input
                    value={args}
                    onChange={(e) => setArgs(e.target.value)}
                    placeholder="path/to/mcp-server.js --flag"
                  />
                </div>
              </>
            )}
            {transport === "http" && (
              <>
                <div className="col-span-2 space-y-2">
                  <Label>{t("pages.plugins.url")}</Label>
                  <Input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="http://localhost:3000"
                  />
                </div>
                <div className="col-span-2">
                  <div className="flex items-center gap-2">
                    <Switch
                      aria-label={t("pages.plugins.useOAuth")}
                      checked={oauthEnabled}
                      onCheckedChange={setOauthEnabled}
                    />
                    <Label>{t("pages.plugins.useOAuth")}</Label>
                  </div>
                  <div className="ml-10 mt-1 text-xs text-muted-foreground">
                    برای بیشتر سرورهای راه‌دور لازم است.
                  </div>
                </div>
                {oauthEnabled && (
                  <div className="col-span-2">
                    <Accordion
                      // Fields keep their values when the dialog is
                      // dismissed and reopened; start expanded when they
                      // hold anything so carried-over credentials are
                      // visible rather than hidden in a collapsed section.
                      defaultValue={
                        oauthClientId || oauthClientSecret || oauthScope
                          ? ["advanced"]
                          : []
                      }
                    >
                      <AccordionItem value="advanced">
                        <AccordionTrigger className="py-2 text-sm">
                          گزینه‌های پیشرفتهٔ OAuth
                        </AccordionTrigger>
                        <AccordionContent className="space-y-3 px-1">
                          <div className="space-y-2">
                            <Label>شناسهٔ کارخواه OAuth</Label>
                            <div className="text-xs text-muted-foreground">
                              اگر راه‌اندازی سرور MCP نیازمند ثبت برنامه است،
                              شناسهٔ کارخواه برنامه را اینجا وارد کنید؛ در غیر
                              این صورت خالی بگذارید.
                            </div>
                            <Input
                              value={oauthClientId}
                              onChange={(e) => setOauthClientId(e.target.value)}
                              placeholder="شناسهٔ کارخواه از پیش ثبت‌شده"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>راز کارخواه OAuth</Label>
                            <div className="text-xs text-muted-foreground">
                              فقط اگر سرور MCP همراه شناسهٔ کارخواه یک راز در
                              اختیارتان گذاشته است، آن را وارد کنید.
                            </div>
                            <Input
                              type="password"
                              value={oauthClientSecret}
                              onChange={(e) =>
                                setOauthClientSecret(e.target.value)
                              }
                              placeholder="راز کارخواه از پیش ثبت‌شده"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>دامنهٔ OAuth</Label>
                            <div className="text-xs text-muted-foreground">
                              دسترسی‌های درخواستی را با فاصله جدا کنید؛ برای
                              استفاده از پیش‌فرض سرور، این بخش را خالی بگذارید.
                            </div>
                            <Input
                              value={oauthScope}
                              onChange={(e) => setOauthScope(e.target.value)}
                              placeholder=""
                            />
                          </div>
                          <div className="text-xs text-muted-foreground">
                            اگر شناسهٔ کارخواه وارد می‌کنید، این نشانی را نزد
                            ارائه‌دهنده به‌عنوان نشانی بازگشت برنامه ثبت کنید:
                            <code>
                              http://localhost:
                              {callbackPort ?? "…"}
                              /callback
                            </code>
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    </Accordion>
                  </div>
                )}
              </>
            )}
            <div className="flex items-center gap-2">
              <Switch
                aria-label={t("pages.plugins.enabled")}
                checked={enabled}
                onCheckedChange={setEnabled}
              />
              <Label>{t("pages.plugins.enabled")}</Label>
            </div>
          </div>
          <div>
            <Button onClick={onCreate} disabled={!name.trim() || isAdding}>
              {isAdding ? t("pages.plugins.adding") : t("pages.plugins.add")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
