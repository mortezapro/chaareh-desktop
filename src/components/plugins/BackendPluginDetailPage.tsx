import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ipc } from "@/ipc/types";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { BackendPluginManifest } from "@/ipc/types/backend_plugin";

type Property = {
  type?: string;
  title?: string;
  secret?: boolean;
  enum?: unknown[];
};

function emptyValueForSchema(value: unknown): unknown {
  if (!value || typeof value !== "object") return "";
  const type = (value as Property).type;
  if (type === "object") return {};
  if (type === "array") return [];
  if (type === "boolean" || type === "checkbox") return false;
  if (type === "number" || type === "integer") return 0;
  return "";
}

function DynamicSettings({
  plugin,
  values,
  saving,
  onSave,
}: {
  plugin: BackendPluginManifest;
  values: Record<string, unknown>;
  saving: boolean;
  onSave: (v: Record<string, unknown>) => void;
}) {
  const properties = (plugin.settings.schema.properties ?? {}) as Record<
    string,
    Property
  >;
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  useEffect(() => setDraft(values), [values]);
  const order =
    (plugin.settings.ui.order as string[] | undefined) ??
    Object.keys(properties);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(draft);
      }}
    >
      {order
        .filter((name) => properties[name])
        .map((name) => {
          const definition = properties[name];
          const masked = typeof draft[name] === "object";
          const value = masked ? "" : String(draft[name] ?? "");
          return (
            <div key={name} className="space-y-1">
              <Label htmlFor={`setting-${name}`}>
                {definition.title ?? name}
              </Label>
              {definition.type === "textarea" ? (
                <Textarea
                  id={`setting-${name}`}
                  value={value}
                  placeholder={
                    masked ? "Configured — leave blank to keep" : undefined
                  }
                  onChange={(e) =>
                    setDraft((x) => ({ ...x, [name]: e.target.value }))
                  }
                />
              ) : definition.type === "boolean" ||
                definition.type === "checkbox" ? (
                <input
                  id={`setting-${name}`}
                  type="checkbox"
                  checked={Boolean(draft[name])}
                  onChange={(e) =>
                    setDraft((x) => ({ ...x, [name]: e.target.checked }))
                  }
                />
              ) : (
                <Input
                  id={`setting-${name}`}
                  type={
                    definition.type === "password" || definition.secret
                      ? "password"
                      : definition.type === "number" ||
                          definition.type === "integer"
                        ? "number"
                        : "text"
                  }
                  value={value}
                  placeholder={
                    masked ? "Configured — leave blank to keep" : undefined
                  }
                  onChange={(e) =>
                    setDraft((x) => ({
                      ...x,
                      [name]:
                        definition.type === "number" ||
                        definition.type === "integer"
                          ? Number(e.target.value)
                          : e.target.value,
                    }))
                  }
                />
              )}
            </div>
          );
        })}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

export function BackendPluginDetailPage({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const account = useQuery({
    queryKey: ["chareh-account", "status"],
    queryFn: () => ipc.charehAccount.status(),
    staleTime: 0,
  });
  const detail = useQuery({
    queryKey: [...queryKeys.backendPlugins.detail, slug],
    queryFn: async () => {
      // Prefer the catalog that drives the list, but do not make a plugin's
      // settings page depend on a catalog refresh. A direct manifest request
      // is the authoritative fallback for stale caches and partial rollouts.
      try {
        const catalog = await ipc.backendPlugins.listCatalog();
        const plugin = catalog.plugins.find((entry) => entry.slug === slug);
        if (plugin) return { plugin };
      } catch {
        // getDetail below keeps an already-addressable plugin configurable
        // while the catalog cache is being refreshed.
      }

      return ipc.backendPlugins.getDetail(slug);
    },
    enabled: account.data?.signedIn === true,
  });
  const status = useQuery({
    queryKey: [...queryKeys.backendPlugins.status, slug],
    queryFn: () => ipc.backendPlugins.getStatus(slug),
    refetchInterval: (query) =>
      query.state.data?.connection.state === "pending_oauth" ? 2_000 : false,
    enabled: account.data?.signedIn === true,
  });
  const settings = useQuery({
    queryKey: [...queryKeys.backendPlugins.settings, slug],
    queryFn: () => ipc.backendPlugins.getSettings(slug),
    enabled: account.data?.signedIn === true,
  });
  const [selectedAction, setSelectedAction] = useState("");
  const [actionInput, setActionInput] = useState("{}");
  const [result, setResult] = useState<unknown>();
  const [error, setError] = useState("");
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.backendPlugins.all });
  const command = useMutation({
    mutationFn: async (name: string) => {
      if (name === "enable") return ipc.backendPlugins.enable(slug);
      if (name === "disable") return ipc.backendPlugins.disable(slug);
      if (name === "disconnect") return ipc.backendPlugins.disconnect(slug);
      if (name === "refresh") return ipc.backendPlugins.refresh(slug);
      const response = await ipc.backendPlugins.connect({ slug });
      if (response.connection.authorizationUrl)
        await ipc.system.openExternalUrl(response.connection.authorizationUrl);
      return response.plugin;
    },
    onSuccess: refresh,
  });
  const save = useMutation({
    mutationFn: (value: Record<string, unknown>) =>
      ipc.backendPlugins.updateSettings({ slug, settings: value }),
    onSuccess: refresh,
  });
  const run = useMutation({
    mutationFn: async () => {
      setError("");
      const input = JSON.parse(actionInput) as Record<string, unknown>;
      const action = detail.data?.plugin.actions.find(
        (a) => a.id === selectedAction,
      );
      if (!action) throw new Error("Select an action.");
      if (
        action.kind === "mutation" &&
        !window.confirm(
          `Allow ${detail.data?.plugin.name} to run “${action.label}”?`,
        )
      )
        throw new Error("Action cancelled.");
      return ipc.backendPlugins.executeAction({
        slug,
        action: action.id,
        input,
        consentGranted: action.kind === "mutation",
      });
    },
    onSuccess: (value) => setResult(value.result),
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });
  const plugin = detail.data?.plugin;
  const state = status.data;
  const actions = plugin?.actions ?? [];
  const selected = useMemo(
    () => actions.find((a) => a.id === selectedAction),
    [actions, selectedAction],
  );
  if (account.isLoading) return <div className="p-8">در حال بررسی حساب…</div>;
  if (!account.data?.signedIn) {
    return (
      <div className="p-8">
        <Alert>
          <AlertTitle>برای پیکربندی افزونه وارد حساب شوید</AlertTitle>
          <AlertDescription className="mt-3">
            <Button
              type="button"
              onClick={() => void ipc.charehAccount.startHostedLogin({})}
            >
              ورود یا ساخت حساب
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  if (detail.isLoading)
    return <div className="p-8">در حال بارگذاری افزونه…</div>;
  if (!plugin || detail.isError) {
    const detailError =
      detail.error instanceof Error
        ? detail.error.message
        : "جزئیات فنی خطا در دسترس نیست.";
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertTitle>افزونه در دسترس نیست</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{detailError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void detail.refetch()}
            >
              تلاش مجدد
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  return (
    <div className="min-w-0 w-full">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between">
              <div>
                <CardTitle className="text-2xl">{plugin.name}</CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  {plugin.description}
                </p>
              </div>
              <Badge>{state?.connection.state ?? "unknown"}</Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {state?.enabled ? (
              <Button
                variant="outline"
                onClick={() => command.mutate("disable")}
              >
                غیرفعال‌سازی
              </Button>
            ) : (
              <Button onClick={() => command.mutate("enable")}>فعال‌سازی</Button>
            )}
            {state?.connection.state === "connected" ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => command.mutate("refresh")}
                >
                  بررسی وضعیت
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => command.mutate("disconnect")}
                >
                  قطع اتصال
                </Button>
              </>
            ) : (
              <Button
                disabled={!state?.enabled}
                onClick={() => command.mutate("connect")}
              >
                اتصال
              </Button>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>تنظیمات</CardTitle>
          </CardHeader>
          <CardContent>
            {settings.data ? (
              <DynamicSettings
                plugin={plugin}
                values={settings.data.settings}
                saving={save.isPending}
                onSave={(v) => save.mutate(v)}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                در حال بارگذاری تنظیمات…
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>قابلیت‌ها و MCP</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {plugin.capabilities.map((c) => (
                <Badge key={c.id} variant="secondary">
                  {c.label} · {c.kind}
                </Badge>
              ))}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              {plugin.mcp.tools.length} ابزار MCP مدیریت‌شده هنگام فعال و متصل
              بودن این افزونه در اختیار عامل قرار می‌گیرد.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>منابع و عملیات</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <select
              className="w-full rounded-md border bg-background p-2"
              value={selectedAction}
              onChange={(e) => {
                setSelectedAction(e.target.value);
                const next = actions.find((a) => a.id === e.target.value);
                setActionInput(
                  JSON.stringify(
                    Object.fromEntries(
                      Object.entries(
                        (next?.input.properties as
                          | Record<string, unknown>
                          | undefined) ?? {},
                      ).map(([key, definition]) => [
                        key,
                        emptyValueForSchema(definition),
                      ]),
                    ),
                    null,
                    2,
                  ),
                );
              }}
            >
              <option value="">یک عملیات را انتخاب کنید</option>
              {actions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.kind === "read" ? "خواندن" : "تغییر"}: {a.label}
                </option>
              ))}
            </select>
            {selected && (
              <>
                <pre className="overflow-auto rounded bg-muted p-3 text-xs">
                  {JSON.stringify(selected.input, null, 2)}
                </pre>
                <Textarea
                  rows={8}
                  value={actionInput}
                  onChange={(e) => setActionInput(e.target.value)}
                />
                <Button disabled={run.isPending} onClick={() => run.mutate()}>
                  اجرای عملیات
                </Button>
              </>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {result !== undefined && (
              <pre className="max-h-96 overflow-auto rounded bg-muted p-3 text-xs">
                {JSON.stringify(result, null, 2)}
              </pre>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>فعالیت و عیب‌یابی</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              آخرین تغییر وضعیت:{" "}
              {state?.updatedAt
                ? new Date(state.updatedAt).toLocaleString()
                : "هنوز فعالیتی ثبت نشده است"}
            </p>
            <p>
              نسخه {plugin.version} · دسته {plugin.category} · وضعیت{" "}
              {plugin.status}
            </p>
            <p>
              اطلاعات ورود فقط در بک‌اند ذخیره می‌شوند و هرگز به این صفحه
              بازنمی‌گردند.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
