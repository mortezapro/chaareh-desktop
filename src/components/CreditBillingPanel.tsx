import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  creditClient,
  creditText,
  type CreditQuote,
} from "@/ipc/types/credits";
import { managedAIClient } from "@/ipc/types/managed_ai";
import { CreditUsageRun } from "./CreditUsageRun";

export function CreditBillingPanel() {
  const { t } = useTranslation("common");
  const cache = useQueryClient();
  const allowances = useQuery({
    queryKey: ["credit-raw-allowances"],
    queryFn: () => managedAIClient.usage(),
    refetchInterval: 15000,
  });
  const wallets = useQuery({
    queryKey: ["credit-wallets"],
    queryFn: () => creditClient.wallets(),
    refetchInterval: 15000,
  });
  const teams = useQuery({
    queryKey: ["credit-teams"],
    queryFn: () => creditClient.teams(),
    refetchInterval: 15000,
  });
  const funding = useQuery({
    queryKey: ["credit-funding"],
    queryFn: () => creditClient.funding(),
    refetchInterval: 15000,
  });
  const offers = useQuery({
    queryKey: ["credit-offers"],
    queryFn: () => creditClient.offers(),
    retry: false,
  });
  const orders = useQuery({
    queryKey: ["credit-orders"],
    queryFn: () => creditClient.orders(),
    refetchInterval: 15000,
  });
  const runs = useQuery({
    queryKey: ["credit-active-runs"],
    queryFn: () => managedAIClient.activeRuns(),
    refetchInterval: 5000,
  });
  const [scope, setScope] = useState("");
  const [selectedRun, setSelectedRun] = useState<{
    runId: string;
    teamId?: string;
  } | null>(null);
  const [cap, setCap] = useState("100");
  const [kind, setKind] = useState<
    "subscription" | "renewal" | "upgrade" | "topup"
  >("subscription");
  const [plan, setPlan] = useState<"pro" | "plus" | "gold">("pro");
  const [seats, setSeats] = useState(2);
  const [payment, setPayment] = useState(250000);
  const [quote, setQuote] = useState<CreditQuote | null>(null);
  const [buyer, setBuyer] = useState("");
  const [order, setOrder] = useState<{
    id: string;
    status: string;
    total: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [usage, setUsage] = useState<Awaited<
    ReturnType<typeof creditClient.usage>
  > | null>(null);
  const orderKey = useRef("");
  useEffect(() => {
    if (funding.data) {
      setScope(funding.data.teamId || "");
      setCap((BigInt(funding.data.maxSpendMicrocredits) / 1000000n).toString());
    }
  }, [funding.data]);
  const wallet = wallets.data?.find((w) => w.teamId === (scope || null));
  const teamDetail = useQuery({
    queryKey: ["credit-team", scope],
    queryFn: () => creditClient.team({ teamId: scope }),
    enabled: !!scope,
  });
  const owner =
    !scope ||
    teams.data?.teams.find((team) => team.id === scope)?.role === "owner";
  const report = useQuery({
    queryKey: ["credit-wallet", wallet?.id],
    queryFn: () => creditClient.wallet({ walletId: wallet!.id }),
    enabled: !!wallet,
    refetchInterval: 15000,
  });
  const refresh = () => {
    for (const key of [
      "credit-wallet",
      "credit-wallets",
      "credit-active-runs",
      "credit-orders",
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const walletPercent = report.data?.consumptionWarningPercent || 0;
  const walletWarning =
    walletPercent >= 95
      ? 95
      : walletPercent >= 80
        ? 80
        : walletPercent >= 50
          ? 50
          : 0;
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const amount = () => (BigInt(cap) * 1000000n).toString();
  return (
    <section className="space-y-4 rounded border p-4">
      <h2 className="text-xl font-semibold">{t("aiCredits.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("aiCredits.costHelp")}</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            await creditClient.setFunding({
              ...(scope ? { teamId: scope } : {}),
              maxSpendMicrocredits: amount(),
            });
            await cache.invalidateQueries({ queryKey: ["credit-funding"] });
          });
        }}
      >
        <label>
          {t("aiCredits.funding")}
          <select
            value={scope}
            disabled={busy}
            onChange={(e) => {
              setScope(e.target.value);
              setQuote(null);
              setOrder(null);
              setUsage(null);
              setSelectedRun(null);
            }}
            className="block rounded border bg-background p-2"
          >
            <option value="">{t("aiCredits.personal")}</option>
            {teams.data?.teams.map((team) => (
              <option
                key={team.id}
                value={team.id}
                disabled={team.usage_enabled === false}
              >
                {team.name} · {team.role}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("aiCredits.cap")}
          <input
            required
            inputMode="numeric"
            pattern="[1-9][0-9]*"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            className="block w-32 rounded border p-2"
          />
        </label>
        <Button disabled={busy}>{t("aiCredits.saveFunding")}</Button>
      </form>
      {scope && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            void act(() => creditClient.manageTeam({ teamId: scope }))
          }
        >
          مدیریت تیم در وب
        </Button>
      )}
      {funding.error && <p role="alert">{String(funding.error)}</p>}
      <p className="text-sm text-muted-foreground">
        تغییر فضای مصرف فقط برای اجراهای جدید اعمال می‌شود؛ حساب اجراهای جاری
        تغییر نمی‌کند.
      </p>
      {wallet && (
        <div>
          <p>
            {t("aiCredits.available")}:{" "}
            {creditText(wallet.availableMicrocredits)} ·{" "}
            {t("aiCredits.reserved")}: {creditText(wallet.reservedMicrocredits)}{" "}
            {t("aiCredits.credits")}
          </p>
          {wallet.nextExpiry && (
            <p>
              {t("aiCredits.expiry")}:{" "}
              {new Date(wallet.nextExpiry).toLocaleString()}
            </p>
          )}
        </div>
      )}
      <p className="text-sm">
        {t("aiCredits.balanceHelp")} {t("aiCredits.legacy")}
      </p>
      {allowances.data
        ?.filter(
          (value) =>
            value.teamId === (scope || null) &&
            value.accountingVersion !== "credits_v1",
        )
        .map((value) => (
          <p key={value.subscriptionId}>
            {value.kind === "welcome" ? "Welcome" : "Legacy"} · raw tokens ·{" "}
            {t("aiCredits.available")}: {value.remaining.toLocaleString()} ·{" "}
            {t("aiCredits.reserved")}: {value.reserved.toLocaleString()} ·{" "}
            {new Date(value.endsAt).toLocaleString()}
          </p>
        ))}
      {walletWarning > 0 && (
        <p role="status">
          {t("aiCredits.warning", { percent: walletWarning })}
        </p>
      )}
      {teamDetail.data && (
        <p>
          {t("aiCredits.seats")}:{" "}
          {teamDetail.data.purchasedSeats ?? teamDetail.data.seats} ·{" "}
          {(teamDetail.data.activeConsumingMembers ??
            teamDetail.data.members.length) +
            (teamDetail.data.reservedConsumingInvitations ??
              teamDetail.data.invitations.length)}
        </p>
      )}
      {orders.data?.orders
        .filter(
          (value) =>
            value.team_id === (scope || null) &&
            ["draft", "pending", "requesting", "review"].includes(value.status),
        )
        .map((value) => (
          <Button
            key={value.id}
            variant="outline"
            onClick={() => setOrder(value)}
          >
            {value.number} · {value.status}
          </Button>
        ))}
      {(error || wallets.error) && (
        <p role="alert">{error || String(wallets.error)}</p>
      )}
      {runs.data?.runs
        .filter((run) => run.status === "budget_paused")
        .map((run) => (
          <div className="space-y-2 rounded border p-3" key={run.id}>
            <p>
              {t("aiCredits.paused")} {run.walletId} ·{" "}
              {creditText(run.usedMicrocredits || "0")} /{" "}
              {creditText(run.maxSpendMicrocredits || "0")}
            </p>
            <p>
              {t("aiCredits.resumeBefore")}:{" "}
              {run.resumeBefore
                ? new Date(run.resumeBefore).toLocaleString()
                : "—"}{" "}
              ·{" "}
              {run.resumeBefore
                ? t("aiCredits.secondsRemaining", {
                    count: Math.max(
                      0,
                      Math.ceil(
                        (Math.min(
                          Date.parse(run.resumeBefore),
                          Date.parse(run.deadline),
                        ) -
                          now) /
                          1000,
                      ),
                    ),
                  })
                : "—"}
            </p>
            <Button
              disabled={
                busy ||
                !/^[1-9]\d*$/.test(cap) ||
                !run.resumeBefore ||
                now >=
                  Math.min(
                    Date.parse(run.resumeBefore),
                    Date.parse(run.deadline),
                  ) ||
                BigInt(cap) * 1000000n <=
                  BigInt(run.maxSpendMicrocredits || "0")
              }
              onClick={() =>
                void act(async () => {
                  await managedAIClient.increaseCap({
                    runId: run.id,
                    maxSpendMicrocredits: amount(),
                    idempotencyKey: crypto.randomUUID(),
                  });
                  refresh();
                })
              }
            >
              {t("aiCredits.resume")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await managedAIClient.cancel({ runId: run.id });
                  refresh();
                })
              }
            >
              {t("aiCredits.stop")}
            </Button>
          </div>
        ))}
      {owner && (
        <details>
          <summary>{t("aiCredits.purchase")}</summary>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                const result = await creditClient.quote({
                  idempotencyKey: crypto.randomUUID(),
                  kind,
                  selection: {
                    mode: scope ? "team" : "personal",
                    ...(scope ? { teamId: scope } : {}),
                    planId: plan,
                    seats: scope ? seats : 1,
                  },
                  ...(kind === "topup" ? { paymentToman: payment } : {}),
                });
                setQuote(result);
                setOrder(null);
                orderKey.current = crypto.randomUUID();
                refresh();
              });
            }}
          >
            <select
              aria-label={t("aiCredits.purchase")}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as typeof kind);
                setQuote(null);
              }}
              className="rounded border bg-background p-2"
            >
              {(["subscription", "renewal", "upgrade", "topup"] as const).map(
                (value) => (
                  <option key={value} value={value}>
                    {t(`aiCredits.${value}`)}
                  </option>
                ),
              )}
            </select>
            {kind === "topup" ? (
              <label>
                {t("aiCredits.payment")}
                <select
                  value={payment}
                  onChange={(e) => {
                    setPayment(Number(e.target.value));
                    setQuote(null);
                  }}
                  className="block rounded border bg-background p-2"
                >
                  {[250000, 1000000, 2500000].map((value) => (
                    <option value={value} key={value}>
                      {value.toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label>
                  {t("aiCredits.plan")}
                  <select
                    value={plan}
                    onChange={(e) => {
                      setPlan(e.target.value as typeof plan);
                      setQuote(null);
                    }}
                    className="block rounded border bg-background p-2"
                  >
                    {offers.data?.plans.map((value) => (
                      <option key={value.id} value={value.id}>
                        {value.name}
                      </option>
                    ))}
                  </select>
                </label>
                {scope && (
                  <label>
                    {t("aiCredits.seats")}
                    <input
                      type="number"
                      min={2}
                      max={
                        offers.data?.plans.find((p) => p.id === plan)
                          ?.maxSeats || 50
                      }
                      value={seats}
                      onChange={(e) => {
                        setSeats(Number(e.target.value));
                        setQuote(null);
                      }}
                      className="block w-24 rounded border p-2"
                    />
                  </label>
                )}
              </>
            )}
            <Button
              variant="outline"
              disabled={
                busy ||
                !offers.data ||
                (kind === "topup"
                  ? !offers.data.topupSalesEnabled
                  : !offers.data.subscriptionSalesEnabled) ||
                (kind === "upgrade" && !offers.data.upgradesEnabled)
              }
            >
              {t("aiCredits.quote")}
            </Button>
          </form>
          {offers.error && <p role="status">{String(offers.error)}</p>}
          {quote && (
            <form
              className="mt-3 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void act(async () =>
                  setOrder(
                    await creditClient.order({
                      idempotencyKey: orderKey.current,
                      quoteId: quote.id,
                      buyer: { name: buyer, address: "", taxId: "" },
                    }),
                  ),
                );
              }}
            >
              <p>
                {quote.snapshot.planName} ·{" "}
                {creditText(
                  quote.snapshot.credit.acquisition.includedMicrocredits,
                )}{" "}
                {t("aiCredits.credits")} ·{" "}
                {quote.snapshot.total.toLocaleString()} toman
              </p>
              <p>
                {t("aiCredits.tax")}: {quote.snapshot.tax.toLocaleString()} ·{" "}
                {t("aiCredits.expires")}:{" "}
                {new Date(quote.expiresAt).toLocaleString()}
              </p>
              <label>
                {t("aiCredits.buyer")}
                <input
                  required
                  minLength={2}
                  maxLength={300}
                  value={buyer}
                  onChange={(e) => setBuyer(e.target.value)}
                  className="mx-2 rounded border p-2"
                />
              </label>
              <Button disabled={busy || !!order}>
                {t("aiCredits.createOrder")}
              </Button>
            </form>
          )}
          {order && (
            <div className="mt-3 flex items-center gap-2">
              <span>{order.status}</span>
              {order.status === "draft" && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await creditClient.cancel({
                        orderId: order.id,
                        idempotencyKey: `cancel:${order.id}`,
                      });
                      setOrder(null);
                      refresh();
                    })
                  }
                >
                  {t("aiCredits.stop")}
                </Button>
              )}
              {order.status === "draft" && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await creditClient.pay({
                        orderId: order.id,
                        idempotencyKey: `pay:${order.id}`,
                      });
                      setOrder({ ...order, status: "pending" });
                    })
                  }
                >
                  {t("aiCredits.pay")}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    setOrder(
                      await creditClient.verify({
                        orderId: order.id,
                        idempotencyKey: `verify:${order.id}`,
                      }),
                    );
                    refresh();
                  })
                }
              >
                {t("aiCredits.verify")}
              </Button>
            </div>
          )}
        </details>
      )}
      {report.data && (
        <div className="space-y-2">
          <h3>{t("aiCredits.limits")}</h3>
          {report.data.memberLimits.map((limit) => {
            const ceiling = limit.overrideSet
              ? limit.overrideMicrocredits
              : limit.defaultMicrocredits;
            const percent =
              ceiling && BigInt(ceiling) > 0n
                ? ((BigInt(limit.usedMicrocredits) +
                    BigInt(limit.reservedMicrocredits)) *
                    100n) /
                  BigInt(ceiling)
                : 0n;
            const warning =
              percent >= 95n
                ? 95
                : percent >= 80n
                  ? 80
                  : percent >= 50n
                    ? 50
                    : 0;
            return (
              <article
                className="space-y-2 rounded border p-3"
                key={limit.userId + limit.windowStartsAt}
              >
                <p className="break-all text-sm">
                  {teamDetail.data?.members.find(
                    (member) => member.id === limit.userId,
                  )?.display_name || limit.userId}
                </p>
                <p>
                  {t("aiCredits.used")}: {creditText(limit.usedMicrocredits)} ·{" "}
                  {t("aiCredits.reserved")}:{" "}
                  {creditText(limit.reservedMicrocredits)} ·{" "}
                  {ceiling === null
                    ? t("aiCredits.unlimited")
                    : creditText(ceiling)}
                </p>
                {warning > 0 && (
                  <p role="status">
                    {t("aiCredits.warning", { percent: warning })}
                  </p>
                )}
                {owner && (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const data = new FormData(event.currentTarget);
                      const mode = data.get("mode");
                      const value = String(data.get("limit"));
                      void act(async () => {
                        await creditClient.limit({
                          walletId: report.data.id,
                          userId: limit.userId,
                          expectedRevision: limit.revision ?? 0,
                          idempotencyKey: crypto.randomUUID(),
                          overrideSet: mode !== "default",
                          microcredits:
                            mode === "custom"
                              ? (BigInt(value || "0") * 1000000n).toString()
                              : null,
                        });
                        refresh();
                      });
                    }}
                  >
                    <select
                      name="mode"
                      aria-label={t("aiCredits.limits")}
                      className="rounded border bg-background p-2"
                    >
                      <option value="default">{t("aiCredits.default")}</option>
                      <option value="custom">{t("aiCredits.custom")}</option>
                      <option value="unlimited">
                        {t("aiCredits.unlimited")}
                      </option>
                    </select>
                    <input
                      name="limit"
                      aria-label={t("aiCredits.cap")}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      className="w-28 rounded border p-2"
                    />
                    <Button disabled={busy} variant="outline">
                      {t("aiCredits.save")}
                    </Button>
                  </form>
                )}
              </article>
            );
          })}
          {report.data.lots.map((lot) => (
            <p key={lot.id} className="text-sm">
              {lot.kind} · {creditText(lot.availableMicrocredits)} ·{" "}
              {new Date(lot.expiresAt).toLocaleString()}
            </p>
          ))}
        </div>
      )}
      {wallet && (
        <div>
          {usage?.entries.map((entry) => (
            <p key={entry.id} className="break-all text-sm">
              {new Date(entry.createdAt).toLocaleString()} · {entry.kind} ·{" "}
              {creditText(entry.microcredits)} · {entry.runId}
              {entry.runId && (
                <Button
                  variant="outline"
                  onClick={() =>
                    setSelectedRun({
                      runId: entry.runId!,
                      teamId: scope || undefined,
                    })
                  }
                >
                  {t("usageRun.title")}
                </Button>
              )}
            </p>
          ))}
          {(!usage || usage.nextCursor) && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const page = await creditClient.usage({
                    walletId: wallet.id,
                    ...(usage?.nextCursor ? { before: usage.nextCursor } : {}),
                  });
                  setUsage((old) => ({
                    ...page,
                    entries: [...(old?.entries || []), ...page.entries],
                  }));
                })
              }
            >
              {t("aiCredits.usage")}
            </Button>
          )}
          {selectedRun && selectedRun.teamId === (scope || undefined) && (
            <CreditUsageRun
              key={`${scope}:${selectedRun.runId}`}
              {...selectedRun}
            />
          )}
        </div>
      )}
    </section>
  );
}
