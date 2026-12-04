// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  handlers: new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >(),
  identity: "credit-account-a",
  open: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: false },
  shell: { openExternal: state.open },
}));
vi.mock("./trusted_handle", () => ({
  registerTrustedIpcHandler: (
    channel: string,
    handler: (event: unknown, input: unknown) => Promise<unknown>,
  ) => state.handlers.set(channel, handler),
}));
vi.mock("../utils/telemetry", () => ({ sendTelemetryException: vi.fn() }));
vi.mock("@/window_infrastructure/main/query_invalidation_bus", () => ({
  queryInvalidationBus: { publish: vi.fn() },
}));
vi.mock("@/main/chareh_account_auth", () => ({
  accountSessionToken: async () => "fixture-session-secret",
  accountManagedIdentity: async () => state.identity,
}));
import { registerCreditHandlers } from "./credit_handlers";
import { creditContracts, microcredits } from "../types/credits";
import { unwrapIpcEnvelope, type IpcInvokeEnvelope } from "../contracts/core";
import {
  creditFunding,
  openCreditPayment,
  setCreditFunding,
} from "../services/credit_billing";

beforeAll(registerCreditHandlers);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  state.identity = "credit-account-a";
});
const invoke = async (channel: string, input?: unknown) =>
  unwrapIpcEnvelope(
    (await state.handlers.get(channel)!({}, input)) as IpcInvokeEnvelope,
  );
const wallet = {
  id: "11111111-1111-4111-8111-111111111111",
  teamId: null,
  accountingVersion: "credits_v1",
  unit: "credits",
  availableMicrocredits: "9007199254740993",
  reservedMicrocredits: "1",
  expiringMicrocredits: "0",
  nextExpiry: null,
};

describe("credit IPC and main-process authentication", () => {
  it("projects product IPC responses and keeps authentication in main", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        runId: wallet.id,
        revision: 1,
        category: "partial",
        comment: "optional",
        deleted: false,
        prompt: "must not reach renderer",
        sessionToken: "secret",
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const output = await invoke(creditContracts.feedback.channel, {
      runId: wallet.id,
    });
    expect(output).toEqual({
      runId: wallet.id,
      revision: 1,
      category: "partial",
      comment: "optional",
      deleted: false,
    });
    await expect(
      invoke(creditContracts.feedback.channel, { runId: "bad" }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = {
      runId: wallet.id,
      idempotencyKey: "feedback-key",
      category: "partial",
      comment: "optional",
      expectedRevision: 1,
      delete: false,
    };
    await invoke(creditContracts.saveFeedback.channel, body);
    const init = fetch.mock.calls[1]?.[1] as RequestInit | undefined;
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(
      "feedback-key",
    );
    expect(init?.body).not.toContain("runId");
  });

  it("reads financial run details without exposing private response fields", async () => {
    const exact = "9007199254740993";
    const totals = {
      modelCalls: "1",
      cachedInputTokens: exact,
      uncachedInputTokens: "0",
      outputTokens: "20",
      reasoningTokens: "10",
      totalTokens: "9007199254741013",
      chargedMicrocredits: "211200",
    };
    const report = {
      version: "usage_run_v1",
      asOf: "2026-10-23T12:00:00Z",
      runId: wallet.id,
      userId: wallet.id,
      teamId: wallet.id,
      status: "completed",
      startedAt: "2026-10-23T11:00:00Z",
      updatedAt: "2026-10-23T12:00:00Z",
      accountingVersion: "credits_v1",
      fundingKind: "paid",
      totals,
      steps: [
        {
          ...totals,
          stepId: wallet.id,
          number: 1,
          startedAt: "2026-10-23T11:00:00Z",
          finishedAt: "2026-10-23T12:00:00Z",
          status: "settled",
          usageStatus: "confirmed",
          accountingVersion: "credits_v1",
          tariffVersion: "deepseek-pro-v1",
          model: "chareh/ai",
          tariff: {
            unit: "microcredits_per_token",
            cachedInput: "44",
            uncachedInput: "1320",
            output: "3960",
          },
          reserved: "300000",
          content: "private step payload",
        },
      ],
      request: "private run payload",
    };
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      expect(new Headers(init.headers).get("Authorization")).toBe(
        "Bearer fixture-session-secret",
      );
      return Response.json(report);
    });
    vi.stubGlobal("fetch", fetch);
    const result = await invoke(creditContracts.usageRun.channel, {
      runId: wallet.id,
      teamId: wallet.id,
    });
    expect(result).toMatchObject({ totals: { cachedInputTokens: exact } });
    expect(JSON.stringify(result)).not.toContain("private");
    expect(fetch.mock.calls[0][0]).toMatch(
      new RegExp(`/billing/usage-runs/${wallet.id}\\?teamId=${wallet.id}$`),
    );
    expect(state.open).not.toHaveBeenCalled();
    await expect(
      invoke(creditContracts.usageRun.channel, { runId: "../orders" }),
    ).rejects.toThrow();
    await expect(
      invoke(creditContracts.usageRun.channel, {
        runId: wallet.id,
        teamId: "invalid",
      }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    report.totals.cachedInputTokens = 9007199254740992 as unknown as string;
    await expect(
      invoke(creditContracts.usageRun.channel, { runId: wallet.id }),
    ).rejects.toThrow();
  });
  it("propagates financial run authorization failures without retrying", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ error: { message: "Access denied" } }, { status: 403 }),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(
      invoke(creditContracts.usageRun.channel, { runId: wallet.id }),
    ).rejects.toThrow("Access denied");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("preserves exact amounts through the real typed handler and main HTTP request", async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get("Authorization")).toBe(
        "Bearer fixture-session-secret",
      );
      return Response.json([wallet]);
    });
    vi.stubGlobal("fetch", fetch);
    expect(await invoke(creditContracts.wallets.channel)).toEqual([wallet]);
    expect(
      JSON.stringify(await invoke(creditContracts.wallets.channel)),
    ).not.toContain("fixture-session-secret");
    expect(fetch.mock.calls[0][0]).toMatch(/\/v1\/billing\/wallets$/);
  });
  it("rejects malformed input before HTTP and strips forged monetary fields", async () => {
    const fetch = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetch);
    await expect(
      invoke(creditContracts.limit.channel, {
        walletId: wallet.id,
        userId: wallet.id,
        idempotencyKey: "limit",
        overrideSet: true,
        microcredits: Number.MAX_SAFE_INTEGER,
      }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    const parsed = creditContracts.quote.input.parse({
      idempotencyKey: "quote",
      kind: "subscription",
      selection: { mode: "personal", seats: 1, planId: "pro", total: 1 },
      includedMicrocredits: "999999999999999999",
    });
    expect(parsed).not.toHaveProperty("includedMicrocredits");
    expect(parsed.selection).not.toHaveProperty("total");
  });
  it("rejects unsafe numeric conversions and int64 overflow", () => {
    expect(microcredits.parse("9223372036854775807")).toBe(
      "9223372036854775807",
    );
    for (const value of [1, "-1", "01", "1e9", "9223372036854775808"])
      expect(microcredits.safeParse(value).success).toBe(false);
  });
  it("scopes funding to the central identity and keeps original runs out of preferences", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ teams: [{ id: wallet.id, usage_enabled: true }] }),
      ),
    );
    await setCreditFunding({
      teamId: wallet.id,
      maxSpendMicrocredits: "200000000",
    });
    expect((await creditFunding()).teamId).toBe(wallet.id);
    state.identity = "credit-account-b";
    expect(await creditFunding()).toEqual({
      maxSpendMicrocredits: "0",
    });
  });
  it("revalidates funding and never silently charges personal funding after revocation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ teams: [{ id: wallet.id, usage_enabled: true }] }),
      ),
    );
    await setCreditFunding({ teamId: wallet.id, maxSpendMicrocredits: "0" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ teams: [{ id: wallet.id, usage_enabled: false }] }),
      ),
    );
    await expect(creditFunding()).rejects.toThrow(
      "Team funding is no longer available",
    );
    await expect(
      setCreditFunding({ teamId: wallet.id, maxSpendMicrocredits: "0" }),
    ).rejects.toThrow();
    await setCreditFunding({ maxSpendMicrocredits: "0" });
    expect((await creditFunding()).teamId).toBeUndefined();
  });
  it("opens an authorized team page without a bearer token in the URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ team: { id: wallet.id } })),
    );
    await invoke(creditContracts.manageTeam.channel, { teamId: wallet.id });
    expect(state.open).toHaveBeenCalledWith(
      `https://app.chaareh.com/teams/${wallet.id}`,
    );
  });
  it("opens only the fixed payment gateway and rejects a malicious redirect", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ url: "https://attacker.example/collect" }),
      ),
    );
    await expect(openCreditPayment(wallet.id, "pay")).rejects.toThrow(
      "invalid redirect",
    );
    expect(state.open).not.toHaveBeenCalled();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ url: "https://www.zarinpal.com/pg/StartPay/A12345" }),
      ),
    );
    await openCreditPayment(wallet.id, "pay");
    expect(state.open).toHaveBeenCalledWith(
      "https://www.zarinpal.com/pg/StartPay/A12345",
    );
  });
});
