import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Loader2, MessageSquare } from "lucide-react";
import {
  deleteIntegration,
  getIntegration,
  saveIntegration,
  testIntegration,
} from "@/api/project-integrations";
import type { ProjectIntegrationProvider } from "@/ipc/types/project_integration";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { showError, showSuccess } from "@/lib/toast";

const statusLabels = {
  not_configured: "تنظیم نشده",
  connected: "متصل",
  connection_failed: "اتصال ناموفق",
  disabled: "غیرفعال",
  needs_attention: "نیازمند بررسی",
} as const;

function IntegrationStatus({ status }: { status?: keyof typeof statusLabels }) {
  return (
    <span className="rounded-full bg-muted px-2 py-1 text-xs">
      {statusLabels[status ?? "not_configured"]}
    </span>
  );
}

function useIntegration(appId: number, provider: ProjectIntegrationProvider) {
  const queryClient = useQueryClient();
  const queryKey = ["project-integrations", appId, provider] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => getIntegration(appId, provider),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const test = useMutation({
    mutationFn: () => testIntegration(appId, provider),
    onSuccess: async () => {
      showSuccess("اتصال با موفقیت برقرار شد.");
      await refresh();
    },
    onError: (error) => showError(error),
  });
  const remove = useMutation({
    mutationFn: () => deleteIntegration(appId, provider),
    onSuccess: async () => {
      showSuccess("اتصال حذف شد.");
      await refresh();
    },
    onError: (error) => showError(error),
  });
  return { ...query, test, remove, refresh };
}

function ZarinPalCard({ appId }: { appId: number }) {
  const integration = useIntegration(appId, "zarinpal");
  const [enabled, setEnabled] = useState(false);
  const [merchantId, setMerchantId] = useState("");
  const [sandbox, setSandbox] = useState(false);
  useEffect(() => {
    if (!integration.data) return;
    setEnabled(integration.data.enabled);
    setSandbox(integration.data.settings.sandbox === true);
  }, [integration.data]);
  const save = useMutation({
    mutationFn: () =>
      saveIntegration(appId, "zarinpal", { enabled, merchantId, sandbox }),
    onSuccess: async () => {
      setMerchantId("");
      showSuccess("تنظیمات زرین‌پال ذخیره شد.");
      await integration.refresh();
    },
    onError: (error) => showError(error),
  });
  const canSave = integration.data?.hasSecret
    ? true
    : merchantId.trim().length > 0;
  return (
    <Card data-testid="zarinpal-integration-card">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            <CardTitle className="text-base">زرین‌پال</CardTitle>
          </div>
          <IntegrationStatus status={integration.data?.status} />
        </div>
        <CardDescription>
          ایجاد، تأیید و پیگیری پرداخت برای همین پروژه
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <Label htmlFor="zarinpal-enabled">فعال</Label>
          <Switch
            id="zarinpal-enabled"
            checked={enabled}
            onCheckedChange={setEnabled}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="merchant-id">Merchant ID</Label>
          <Input
            id="merchant-id"
            type="password"
            autoComplete="off"
            value={merchantId}
            onChange={(event) => setMerchantId(event.target.value)}
            placeholder={
              integration.data?.hasSecret
                ? "ذخیره شده — برای تغییر مقدار جدید وارد کنید"
                : "Merchant ID را وارد کنید"
            }
          />
        </div>
        <div className="flex items-center justify-between">
          <div>
            <Label htmlFor="zarinpal-sandbox">محیط آزمایشی</Label>
            <p className="text-xs text-muted-foreground">
              Callback باید یک نشانی امن HTTPS متعلق به اپ یا بک‌اند باشد.
            </p>
          </div>
          <Switch
            id="zarinpal-sandbox"
            checked={sandbox}
            onCheckedChange={setSandbox}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          قابلیت‌ها: ایجاد پرداخت، تأیید پرداخت، پیگیری وضعیت
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => save.mutate()}
            disabled={!canSave || save.isPending}
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            ذخیره
          </Button>
          <Button
            variant="outline"
            onClick={() => integration.test.mutate()}
            disabled={
              !integration.data?.hasSecret || integration.test.isPending
            }
          >
            تست اتصال
          </Button>
          <Button
            variant="destructive"
            onClick={() => integration.remove.mutate()}
            disabled={
              !integration.data?.hasSecret || integration.remove.isPending
            }
          >
            حذف اتصال
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function MeliPayamakCard({ appId }: { appId: number }) {
  const integration = useIntegration(appId, "melipayamak");
  const [enabled, setEnabled] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [senderNumber, setSenderNumber] = useState("");
  const [patternId, setPatternId] = useState("");
  useEffect(() => {
    if (!integration.data) return;
    setEnabled(integration.data.enabled);
    setSenderNumber(String(integration.data.settings.senderNumber ?? ""));
    setPatternId(String(integration.data.settings.patternId ?? ""));
  }, [integration.data]);
  const save = useMutation({
    mutationFn: () =>
      saveIntegration(appId, "melipayamak", {
        enabled,
        username,
        password,
        senderNumber,
        patternId: patternId ? Number(patternId) : undefined,
      }),
    onSuccess: async () => {
      setUsername("");
      setPassword("");
      showSuccess("تنظیمات ملی‌پیامک ذخیره شد.");
      await integration.refresh();
    },
    onError: (error) => showError(error),
  });
  const hasNewCredentials = username.trim() !== "" && password !== "";
  const canSave =
    senderNumber.trim() !== "" &&
    (integration.data?.hasSecret || hasNewCredentials);
  return (
    <Card data-testid="melipayamak-integration-card">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5" />
            <CardTitle className="text-base">ملی‌پیامک</CardTitle>
          </div>
          <IntegrationStatus status={integration.data?.status} />
        </div>
        <CardDescription>
          ارسال SMS، OTP، پیام زمان‌بندی‌شده و گزارش ارسال
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <Label htmlFor="melipayamak-enabled">فعال</Label>
          <Switch
            id="melipayamak-enabled"
            checked={enabled}
            onCheckedChange={setEnabled}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="meli-username">نام کاربری</Label>
            <Input
              id="meli-username"
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={
                integration.data?.hasSecret ? "ذخیره شده" : "نام کاربری"
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meli-password">رمز عبور</Label>
            <Input
              id="meli-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                integration.data?.hasSecret ? "ذخیره شده" : "رمز عبور"
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sender-number">شماره فرستنده</Label>
            <Input
              id="sender-number"
              value={senderNumber}
              onChange={(e) => setSenderNumber(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pattern-id">Pattern ID برای OTP</Label>
            <Input
              id="pattern-id"
              inputMode="numeric"
              value={patternId}
              onChange={(e) => setPatternId(e.target.value.replace(/\D/g, ""))}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          اطلاعات ورود پس از ذخیره در این دستگاه نگهداری یا دوباره نمایش داده
          نمی‌شود.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => save.mutate()}
            disabled={!canSave || save.isPending}
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            ذخیره
          </Button>
          <Button
            variant="outline"
            onClick={() => integration.test.mutate()}
            disabled={
              !integration.data?.hasSecret || integration.test.isPending
            }
          >
            تست اتصال
          </Button>
          <Button
            variant="destructive"
            onClick={() => integration.remove.mutate()}
            disabled={
              !integration.data?.hasSecret || integration.remove.isPending
            }
          >
            حذف اتصال
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ProjectIntegrations({ appId }: { appId: number }) {
  return (
    <section className="space-y-3" aria-labelledby="project-integrations-title">
      <div>
        <h3 id="project-integrations-title" className="text-lg font-semibold">
          اتصال‌های پروژه
        </h3>
        <p className="text-sm text-muted-foreground">
          کلیدها فقط در بک‌اند امن چاره ذخیره می‌شوند و وارد سورس پروژه نمی‌شوند.
        </p>
      </div>
      <ZarinPalCard appId={appId} />
      <MeliPayamakCard appId={appId} />
    </section>
  );
}
