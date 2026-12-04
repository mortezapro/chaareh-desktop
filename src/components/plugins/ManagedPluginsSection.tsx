import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PluginSettingsDialog } from "./PluginSettingsDialog";
import { BackendPluginDetailPage } from "./BackendPluginDetailPage";
import { ipc } from "@/ipc/types";
import { queryKeys } from "@/lib/queryKeys";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { PluginTable } from "./PluginTable";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function ManagedPluginsSection() {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const { t } = useTranslation("common");
  const client = useQueryClient();
  const [category, setCategory] = useState("all");
  const [mutationError, setMutationError] = useState<string | null>(null);
  const account = useQuery({
    queryKey: ["chareh-account", "status"],
    queryFn: () => ipc.charehAccount.status(),
    staleTime: 0,
  });
  const { refetch: refetchAccount } = account;
  useEffect(() => {
    const refreshAccount = () => void refetchAccount();
    window.addEventListener("focus", refreshAccount);
    return () => window.removeEventListener("focus", refreshAccount);
  }, [refetchAccount]);
  const catalog = useQuery({
    queryKey: queryKeys.backendPlugins.catalog,
    queryFn: () => ipc.backendPlugins.listCatalog(),
    enabled: account.data?.signedIn === true,
  });
  const statuses = useQuery({
    queryKey: queryKeys.backendPlugins.status,
    enabled: account.data?.signedIn === true && !!catalog.data,
    queryFn: async () =>
      Object.fromEntries(
        await Promise.all(
          (catalog.data?.plugins ?? []).map(async (plugin) => [
            plugin.slug,
            await ipc.backendPlugins.getStatus(plugin.slug),
          ]),
        ),
      ),
  });
  const mutate = useMutation({
    mutationFn: async ({
      slug,
      command,
    }: {
      slug: string;
      command: string;
    }) => {
      if (command === "enable") return ipc.backendPlugins.enable(slug);
      if (command === "disable") return ipc.backendPlugins.disable(slug);
      if (command === "disconnect") return ipc.backendPlugins.disconnect(slug);
      const result = await ipc.backendPlugins.connect({ slug });
      if (result.connection.authorizationUrl)
        await ipc.system.openExternalUrl(result.connection.authorizationUrl);
      return result.plugin;
    },
    onMutate: () => setMutationError(null),
    onSuccess: async () => {
      await client.invalidateQueries({
        queryKey: queryKeys.backendPlugins.all,
      });
    },
    onError: (error) =>
      setMutationError(
        error instanceof Error ? error.message : "فعال‌سازی افزونه ناموفق بود.",
      ),
  });
  const plugins = useMemo(() => {
    return (catalog.data?.plugins ?? []).filter(
      (p) => category === "all" || p.category === category,
    );
  }, [catalog.data, category]);
  const categories = [
    ...new Set((catalog.data?.plugins ?? []).map((p) => p.category)),
  ];

  if (account.isLoading) {
    return (
      <section className="mt-10">
        <PluginTable
          label="افزونه‌های مدیریت‌شده"
          rows={[]}
          loading
          onCommand={async () => {}}
        />
      </section>
    );
  }

  if (!account.data?.signedIn) {
    return (
      <section className="mt-10" data-testid="managed-plugins-sign-in">
        <Card>
          <CardHeader>
            <CardTitle>برای استفاده از افزونه‌ها وارد حساب شوید</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              افزونه‌های مدیریت‌شده به حساب چاره متصل هستند. پس از ورود، فهرست
              افزونه‌ها و گزینه‌های پیکربندی در دسترس خواهند بود.
            </p>
            <Button onClick={() => void ipc.charehAccount.startHostedLogin({})}>
              ورود یا ساخت حساب
            </Button>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="mt-10 space-y-4" data-testid="managed-plugins">
      <div>
        <h2 className="text-xl font-semibold">افزونه‌های مدیریت‌شده</h2>
      </div>
      <PluginSettingsDialog
        open={selectedSlug !== null}
        onClose={() => setSelectedSlug(null)}
      >
        {selectedSlug !== null && (
          <BackendPluginDetailPage key={selectedSlug} slug={selectedSlug} />
        )}
      </PluginSettingsDialog>
      <Select
        value={category}
        onValueChange={(value) => {
          if (value !== null) setCategory(value);
        }}
      >
        <SelectTrigger className="w-52" aria-label="دسته‌بندی افزونه‌ها">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">همهٔ دسته‌ها</SelectItem>
          {categories.map((value) => (
            <SelectItem key={value} value={value}>
              {value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {statuses.isError && (
        <Alert variant="destructive">
          <AlertTitle>وضعیت افزونه‌ها در دسترس نیست</AlertTitle>
          <AlertDescription>
            برای دریافت وضعیت و انجام عملیات، تازه‌سازی را بزنید.
          </AlertDescription>
        </Alert>
      )}
      {mutationError && (
        <Alert variant="destructive">
          <AlertTitle>عملیات افزونه انجام نشد</AlertTitle>
          <AlertDescription>{mutationError}</AlertDescription>
        </Alert>
      )}
      {catalog.isError ? (
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">
            فهرست افزونه‌های مدیریت‌شده در دسترس نیست و نسخهٔ آفلاینی نیز وجود
            ندارد.
          </CardContent>
        </Card>
      ) : (
        <PluginTable
          loading={catalog.isLoading}
          label="افزونه‌های مدیریت‌شده"
          busy={mutate.isPending}
          onRefresh={async () => {
            await catalog.refetch();
            await statuses.refetch();
          }}
          onCommand={(row, command) =>
            mutate.mutateAsync({ slug: row.id, command })
          }
          rows={plugins.map((plugin) => {
            const state = statuses.data?.[plugin.slug];
            const connected = state?.connection.state === "connected";
            return {
              id: plugin.slug,
              name: plugin.name,
              description: plugin.description,
              kind: plugin.category,
              enabled: !!state?.enabled,
              disabled: !state || statuses.isFetching,
              enableBlocked: plugin.status === "deprecated",
              onOpen: () => setSelectedSlug(plugin.slug),
              status: (
                <Badge
                  variant={
                    plugin.status === "deprecated" ? "destructive" : "secondary"
                  }
                >
                  {!state
                    ? t("loading")
                    : connected
                      ? t("pluginTable.connected")
                      : state.enabled
                        ? t("pluginTable.enabled")
                        : t("pluginTable.disabled")}
                </Badge>
              ),
              tools: `${plugin.actions.length} actions · ${plugin.mcp.tools.length} MCP`,
              actions: (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedSlug(plugin.slug)}
                  >
                    تنظیمات
                  </Button>
                  {state?.enabled ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        mutate.isPending ||
                        !state ||
                        (plugin.status === "deprecated" && !state.enabled)
                      }
                      onClick={() =>
                        mutate.mutate({
                          slug: plugin.slug,
                          command: "disable",
                        })
                      }
                    >
                      غیرفعال‌سازی
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={
                        mutate.isPending ||
                        !state ||
                        (plugin.status === "deprecated" && !state.enabled)
                      }
                      onClick={() =>
                        mutate.mutate({
                          slug: plugin.slug,
                          command: "enable",
                        })
                      }
                    >
                      {mutate.isPending ? "در حال فعال‌سازی…" : "فعال‌سازی"}
                    </Button>
                  )}
                  {state?.enabled &&
                    !connected &&
                    plugin.connection.supportsOAuth && (
                      <Button
                        size="sm"
                        disabled={
                          mutate.isPending ||
                          !state ||
                          (plugin.status === "deprecated" && !state.enabled)
                        }
                        onClick={() =>
                          mutate.mutate({
                            slug: plugin.slug,
                            command: "connect",
                          })
                        }
                      >
                        اتصال
                      </Button>
                    )}
                  {state?.enabled &&
                    !connected &&
                    !plugin.connection.supportsOAuth && (
                      <Button
                        size="sm"
                        onClick={() => setSelectedSlug(plugin.slug)}
                      >
                        پیکربندی
                      </Button>
                    )}
                  {connected && (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={
                        mutate.isPending ||
                        !state ||
                        (plugin.status === "deprecated" && !state.enabled)
                      }
                      onClick={() =>
                        mutate.mutate({
                          slug: plugin.slug,
                          command: "disconnect",
                        })
                      }
                    >
                      قطع اتصال
                    </Button>
                  )}
                </div>
              ),
            };
          })}
        />
      )}
    </section>
  );
}
