import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cloud,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  RotateCcw,
  Rocket,
  Server,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  createProjectDeployment,
  cancelProjectDeployment,
  deleteIntegration,
  getIntegration,
  getProjectDeployments,
  getProjectDeploymentLogs,
  refreshProjectDeployment,
  retryProjectDeployment,
  rollbackProjectDeployment,
  saveIntegration,
  testIntegration,
} from "@/api/project-integrations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { showError, showSuccess } from "@/lib/toast";

type Provider = "liara" | "arvancloud";

const providerMeta = {
  liara: {
    title: "لیارا",
    description: "انتشار سریع کانتینر روی سرویس ابری مدیریت‌شده",
    icon: Cloud,
  },
  arvancloud: {
    title: "ابر آروان",
    description: "ساخت سرور ابری و اجرای خودکار کانتینر پروژه",
    icon: Server,
  },
} as const;

const deploymentLabels = {
  queued: "در صف",
  provisioning: "در حال آماده‌سازی",
  deploying: "در حال انتشار",
  ready: "آماده",
  failed: "ناموفق",
  needs_dns: "نیازمند تنظیم DNS",
  canceled: "لغوشده",
} as const;

function stringSetting(settings: Record<string, unknown>, key: string) {
  const value = settings[key];
  return typeof value === "string" ? value : "";
}

export function ProjectDeployment({ appId }: { appId: number }) {
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState<Provider>("liara");
  const [token, setToken] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [appName, setAppName] = useState("");
  const [serverName, setServerName] = useState("");
  const [region, setRegion] = useState("");
  const [plan, setPlan] = useState("");
  const [bundlePlan, setBundlePlan] = useState("free");
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [imageId, setImageId] = useState("");
  const [containerImage, setContainerImage] = useState("");
  const [buildFromSource, setBuildFromSource] = useState(true);
  const [dockerfile, setDockerfile] = useState("Dockerfile");
  const [port, setPort] = useState("3000");
  const [domain, setDomain] = useState("");
  const [dnsZone, setDNSZone] = useState("");
  const [dnsRecordName, setDNSRecordName] = useState("");
  const [autoDNS, setAutoDNS] = useState(true);
  const [visibleLogs, setVisibleLogs] = useState<{
    id: string;
    value: string;
  } | null>(null);

  const integrationKey = ["project-integrations", appId, provider] as const;
  const integration = useQuery({
    queryKey: integrationKey,
    queryFn: () => getIntegration(appId, provider),
  });
  const deployments = useQuery({
    queryKey: ["project-deployments", appId],
    queryFn: async () => {
      const result = await getProjectDeployments(appId);
      const active = result.deployments.filter((item) =>
        ["queued", "provisioning", "deploying"].includes(item.status),
      );
      if (active.length) {
        await Promise.allSettled(
          active.map((item) => refreshProjectDeployment(appId, item.id)),
        );
        return getProjectDeployments(appId);
      }
      return result;
    },
    refetchInterval: 8_000,
  });

  useEffect(() => {
    if (!integration.data) return;
    const settings = integration.data.settings;
    setEnabled(integration.data.enabled);
    setAppName(stringSetting(settings, "appName"));
    setServerName(stringSetting(settings, "serverName"));
    setRegion(stringSetting(settings, "region"));
    setPlan(stringSetting(settings, "plan"));
    setBundlePlan(stringSetting(settings, "bundlePlan") || "free");
    setCreateIfMissing(settings.createIfMissing !== false);
    setImageId(stringSetting(settings, "image"));
    setContainerImage(stringSetting(settings, "containerImage"));
    setPort(String(settings.port ?? 3000));
    setDomain(stringSetting(settings, "domain"));
    setDNSZone(stringSetting(settings, "dnsZone"));
    setDNSRecordName(stringSetting(settings, "dnsRecordName"));
    setAutoDNS(settings.autoDNS !== false);
    setToken("");
  }, [integration.data]);

  const commonInput = () => ({
    enabled,
    containerImage: containerImage.trim(),
    port: Number(port),
    domain: domain.trim(),
    dnsZone: provider === "arvancloud" ? dnsZone.trim() : undefined,
    dnsRecordName: provider === "arvancloud" ? dnsRecordName.trim() : undefined,
    autoDNS,
  });
  const providerInput = () =>
    provider === "liara"
      ? {
          appName: appName.trim(),
          platform: "docker",
          plan: plan.trim(),
          bundlePlan: bundlePlan.trim(),
          createIfMissing,
        }
      : {
          serverName: serverName.trim(),
          region: region.trim(),
          plan: plan.trim(),
          image: imageId.trim(),
        };

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: integrationKey }),
      queryClient.invalidateQueries({
        queryKey: ["project-deployments", appId],
      }),
    ]);
  };
  const save = useMutation({
    mutationFn: () => {
      const secret = token.trim()
        ? provider === "liara"
          ? { apiToken: token.trim() }
          : { apiKey: token.trim() }
        : {};
      return saveIntegration(appId, provider, {
        ...commonInput(),
        ...providerInput(),
        ...secret,
      });
    },
    onSuccess: async () => {
      setToken("");
      showSuccess("تنظیمات انتشار ذخیره شد.");
      await refresh();
    },
    onError: (error) => showError(error),
  });
  const test = useMutation({
    mutationFn: () => testIntegration(appId, provider),
    onSuccess: async () => {
      showSuccess("اتصال با موفقیت برقرار شد.");
      await refresh();
    },
    onError: showError,
  });
  const remove = useMutation({
    mutationFn: () => deleteIntegration(appId, provider),
    onSuccess: async () => {
      showSuccess("اتصال انتشار حذف شد.");
      await refresh();
    },
    onError: showError,
  });
  const deploy = useMutation({
    mutationFn: () =>
      createProjectDeployment(appId, {
        provider,
        buildFromSource,
        dockerfile,
        ...commonInput(),
        ...providerInput(),
      }),
    onSuccess: async () => {
      showSuccess("فرآیند انتشار آغاز شد.");
      await refresh();
    },
    onError: showError,
  });
  const deploymentAction = useMutation({
    mutationFn: async ({
      id,
      action,
    }: {
      id: string;
      action: "retry" | "cancel" | "rollback" | "logs";
    }) => {
      if (action === "retry") return retryProjectDeployment(appId, id);
      if (action === "cancel") return cancelProjectDeployment(appId, id);
      if (action === "rollback") return rollbackProjectDeployment(appId, id);
      const result = await getProjectDeploymentLogs(appId, id);
      setVisibleLogs({ id, value: JSON.stringify(result.logs, null, 2) });
      return result;
    },
    onSuccess: async (_result, variables) => {
      if (variables.action !== "logs") {
        showSuccess("عملیات انتشار انجام شد.");
        await refresh();
      }
    },
    onError: (error) => showError(error),
  });

  const providerFieldsValid =
    provider === "liara"
      ? /^[a-z][a-z0-9-]{2,62}$/.test(appName) &&
        (!createIfMissing || Boolean(plan.trim() && bundlePlan.trim()))
      : Boolean(
          serverName.trim() && region.trim() && plan.trim() && imageId.trim(),
        );
  const validPort = Number(port) > 0 && Number(port) <= 65535;
  const dnsValid =
    provider !== "arvancloud" ||
    !domain.trim() ||
    !autoDNS ||
    Boolean(dnsZone.trim() && dnsRecordName.trim());
  const canSave =
    providerFieldsValid &&
    validPort &&
    dnsValid &&
    (integration.data?.hasSecret || token.trim());
  const canDeploy =
    integration.data?.enabled &&
    integration.data.hasSecret &&
    providerFieldsValid &&
    validPort &&
    dnsValid &&
    containerImage.trim();
  const ProviderIcon = providerMeta[provider].icon;

  return (
    <div className="space-y-5" data-testid="project-deployment">
      <div className="grid gap-3 md:grid-cols-2">
        {(Object.keys(providerMeta) as Provider[]).map((item) => {
          const meta = providerMeta[item];
          const Icon = meta.icon;
          const selected = provider === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => setProvider(item)}
              className={`flex items-start gap-4 rounded-2xl border p-4 text-right transition-colors ${selected ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "bg-card hover:bg-muted/40"}`}
            >
              <span
                className={`grid size-11 shrink-0 place-items-center rounded-xl ${selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
              >
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 font-semibold">
                  {meta.title}
                  {selected && <CheckCircle2 className="size-4 text-primary" />}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {meta.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/25 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <ProviderIcon className="size-5" />
            </span>
            <div>
              <p className="font-semibold">
                اتصال به {providerMeta[provider].title}
              </p>
              <p className="text-xs text-muted-foreground">
                {integration.data?.hasSecret
                  ? "کلید دسترسی به‌صورت امن ذخیره شده است"
                  : "برای شروع، کلید دسترسی را وارد کنید"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              {integration.data?.status === "connected"
                ? "متصل"
                : integration.data?.status === "disabled"
                  ? "غیرفعال"
                  : "تنظیم نشده"}
            </Badge>
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label="فعال بودن اتصال"
            />
          </div>
        </div>
        <CardContent className="space-y-5 pt-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="deployment-token">
                {provider === "liara" ? "API Token لیارا" : "API Key ابر آروان"}
              </Label>
              <Input
                id="deployment-token"
                type="password"
                autoComplete="new-password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={
                  integration.data?.hasSecret
                    ? "ذخیره شده — فقط برای تغییر، مقدار جدید وارد کنید"
                    : "کلید دسترسی"
                }
              />
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" /> این مقدار در پروژه یا رابط
                کاربری نگهداری نمی‌شود.
              </p>
            </div>
            {provider === "liara" ? (
              <>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="liara-app-name">نام برنامه در لیارا</Label>
                  <Input
                    id="liara-app-name"
                    dir="ltr"
                    value={appName}
                    onChange={(e) => setAppName(e.target.value.toLowerCase())}
                    placeholder="my-app"
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl border px-4 py-3 md:col-span-2">
                  <div>
                    <Label htmlFor="create-liara-app">
                      ساخت برنامه در صورت نبودن
                    </Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      چاره قبل از انتشار وجود برنامه را بررسی می‌کند.
                    </p>
                  </div>
                  <Switch
                    id="create-liara-app"
                    checked={createIfMissing}
                    onCheckedChange={setCreateIfMissing}
                  />
                </div>
                {createIfMissing && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="liara-plan">شناسه پلن</Label>
                      <Input
                        id="liara-plan"
                        dir="ltr"
                        value={plan}
                        onChange={(e) => setPlan(e.target.value)}
                        placeholder="free"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="liara-bundle">شناسه Feature plan</Label>
                      <Input
                        id="liara-bundle"
                        dir="ltr"
                        value={bundlePlan}
                        onChange={(e) => setBundlePlan(e.target.value)}
                        placeholder="free"
                      />
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="arvan-server">نام سرور</Label>
                  <Input
                    id="arvan-server"
                    dir="ltr"
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    placeholder="my-app-production"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="arvan-region">شناسه منطقه</Label>
                  <Input
                    id="arvan-region"
                    dir="ltr"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="ir-thr-at1"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="arvan-plan">شناسه پلن سرور</Label>
                  <Input
                    id="arvan-plan"
                    dir="ltr"
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="arvan-image">شناسه تصویر سیستم‌عامل</Label>
                  <Input
                    id="arvan-image"
                    dir="ltr"
                    value={imageId}
                    onChange={(e) => setImageId(e.target.value)}
                  />
                </div>
              </>
            )}
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="container-image">آدرس Docker image</Label>
              <Input
                id="container-image"
                dir="ltr"
                value={containerImage}
                onChange={(e) => setContainerImage(e.target.value)}
                placeholder="registry.example.com/team/app:latest"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border px-4 py-3 md:col-span-2">
              <div>
                <Label htmlFor="build-from-source">
                  Build و Push سورس پروژه
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  با Docker محلی، image ساخته و به Registry ارسال می‌شود.
                </p>
              </div>
              <Switch
                id="build-from-source"
                checked={buildFromSource}
                onCheckedChange={setBuildFromSource}
              />
            </div>
            {buildFromSource && (
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="dockerfile">مسیر Dockerfile</Label>
                <Input
                  id="dockerfile"
                  dir="ltr"
                  value={dockerfile}
                  onChange={(event) => setDockerfile(event.target.value)}
                  placeholder="Dockerfile"
                />
                <p className="text-xs text-muted-foreground">
                  Docker باید نصب باشد و Registry مقصد قبلاً Login شده باشد.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="deployment-port">پورت برنامه</Label>
              <Input
                id="deployment-port"
                dir="ltr"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
              />
            </div>
            {provider === "arvancloud" && domain.trim() && autoDNS && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="dns-zone">دامنه اصلی در پنل آروان</Label>
                  <Input
                    id="dns-zone"
                    dir="ltr"
                    value={dnsZone}
                    onChange={(event) => setDNSZone(event.target.value)}
                    placeholder="example.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dns-record-name">نام رکورد</Label>
                  <Input
                    id="dns-record-name"
                    dir="ltr"
                    value={dnsRecordName}
                    onChange={(event) => setDNSRecordName(event.target.value)}
                    placeholder="app یا @"
                  />
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="deployment-domain">دامنه اختصاصی (اختیاری)</Label>
              <Input
                id="deployment-domain"
                dir="ltr"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="app.example.com"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border px-4 py-3 md:col-span-2">
              <div>
                <Label htmlFor="auto-dns">تنظیم خودکار DNS</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  در صورت پشتیبانی سرویس و دسترسی کلید، رکورد دامنه خودکار تنظیم
                  می‌شود.
                </p>
              </div>
              <Switch
                id="auto-dns"
                checked={autoDNS}
                onCheckedChange={setAutoDNS}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button
              onClick={() => save.mutate(undefined)}
              disabled={!canSave || save.isPending}
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              ذخیره اتصال
            </Button>
            <Button
              variant="outline"
              onClick={() => test.mutate(undefined)}
              disabled={!integration.data?.hasSecret || test.isPending}
            >
              تست اتصال
            </Button>
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => remove.mutate(undefined)}
              disabled={!integration.data?.hasSecret || remove.isPending}
            >
              <Trash2 className="size-4" />
              حذف اتصال
            </Button>
            <Button
              className="me-auto"
              onClick={() => deploy.mutate(undefined)}
              disabled={!canDeploy || deploy.isPending}
            >
              {deploy.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Rocket className="size-4" />
              )}
              انتشار پروژه
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-semibold">تاریخچه انتشار</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                آخرین اجراها و وضعیت دامنه‌ی پروژه
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => deployments.refetch()}
            >
              به‌روزرسانی
            </Button>
          </div>
          <div className="space-y-2">
            {deployments.data?.deployments.length ? (
              deployments.data.deployments.map((item, index) => (
                <div key={item.id} className="rounded-xl border px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="grid size-9 place-items-center rounded-lg bg-muted">
                      <Rocket className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {providerMeta[item.provider].title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.createdAt
                          ? new Intl.DateTimeFormat("fa-IR", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }).format(new Date(item.createdAt))
                          : item.id}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {deploymentLabels[item.status]}
                    </Badge>
                    {item.targetUrl && (
                      <a
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        href={item.targetUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        مشاهده
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      title="لاگ انتشار"
                      onClick={() =>
                        deploymentAction.mutate({
                          id: item.id,
                          action: "logs",
                        })
                      }
                    >
                      <FileText className="size-4" />
                    </Button>
                    {item.status === "failed" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="تلاش مجدد"
                        onClick={() =>
                          deploymentAction.mutate({
                            id: item.id,
                            action: "retry",
                          })
                        }
                      >
                        <RefreshCw className="size-4" />
                      </Button>
                    )}
                    {["queued", "provisioning", "deploying"].includes(
                      item.status,
                    ) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="لغو انتشار"
                        onClick={() => {
                          if (
                            window.confirm(
                              item.provider === "arvancloud"
                                ? "با لغو انتشار، سرور ساخته‌شده در آروان حذف می‌شود. ادامه می‌دهید؟"
                                : "انتشار در حال اجرا لغو شود؟",
                            )
                          ) {
                            deploymentAction.mutate({
                              id: item.id,
                              action: "cancel",
                            });
                          }
                        }}
                      >
                        <XCircle className="size-4" />
                      </Button>
                    )}
                    {item.provider === "liara" &&
                      index === 0 &&
                      deployments.data.deployments.length > 1 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="بازگشت به نسخه قبل"
                          onClick={() =>
                            deploymentAction.mutate({
                              id: item.id,
                              action: "rollback",
                            })
                          }
                        >
                          <RotateCcw className="size-4" />
                        </Button>
                      )}
                  </div>
                  {visibleLogs?.id === item.id && (
                    <pre
                      className="mt-3 max-h-64 overflow-auto rounded-lg bg-muted p-3 text-left text-xs"
                      dir="ltr"
                    >
                      {visibleLogs.value}
                    </pre>
                  )}
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
                هنوز انتشاری ثبت نشده است.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
