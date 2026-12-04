import { productContracts } from "./product";
import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";

// Keep microcredits as strings at every renderer/main/API boundary. In
// particular, z.coerce.number() would silently lose balances above 2^53.
export const microcredits = z
  .string()
  .regex(/^(0|[1-9]\d*)$/)
  .refine(
    (value) =>
      value.length <= 19 &&
      /^(0|[1-9]\d*)$/.test(value) &&
      BigInt(value) <= 9223372036854775807n,
    "Microcredits exceed int64",
  );
export const creditWallet = z.object({
  id: z.string().uuid(),
  teamId: z.string().uuid().nullable(),
  accountingVersion: z.literal("credits_v1"),
  unit: z.literal("credits"),
  availableMicrocredits: microcredits,
  reservedMicrocredits: microcredits,
  expiringMicrocredits: microcredits,
  nextExpiry: z.string().nullable(),
});
export const memberLimit = z.object({
  userId: z.string().uuid(),
  revision: z.number().int().nonnegative().optional(),
  defaultMicrocredits: microcredits,
  overrideSet: z.boolean(),
  overrideMicrocredits: microcredits.nullable(),
  usedMicrocredits: microcredits,
  reservedMicrocredits: microcredits,
  remainingMicrocredits: microcredits.nullable(),
  windowStartsAt: z.string(),
  windowEndsAt: z.string(),
});
export const walletReport = creditWallet.extend({
  consumptionWarningPercent: z.number().int().min(0).max(100).optional(),
  lots: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.string(),
      grantedMicrocredits: microcredits,
      availableMicrocredits: microcredits,
      reservedMicrocredits: microcredits,
      startsAt: z.string(),
      expiresAt: z.string(),
      tariffVersion: z.enum(["deepseek-pro-v1", "chareh-v1"]),
    }),
  ),
  memberLimits: z.array(memberLimit),
});
export const creditSelection = z.object({
  mode: z.enum(["personal", "team"]),
  teamId: z.string().uuid().optional(),
  planId: z.enum(["pro", "plus", "gold"]),
  seats: z.number().int().min(1).max(50),
});
export const creditQuote = z.object({
  accountingVersion: z.literal("credits_v1"),
  unit: z.literal("credits"),
  id: z.string().uuid(),
  expiresAt: z.string(),
  snapshot: z.object({
    planName: z.string(),
    seats: z.number(),
    total: z.number().int(),
    tax: z.number().int(),
    credit: z.object({
      accountingVersion: z.literal("credits_v1"),
      unit: z.literal("credits"),
      kind: z.enum(["subscription", "topup", "renewal", "upgrade"]),
      walletId: z.string().uuid(),
      startsAt: z.string().optional(),
      endsAt: z.string().optional(),
      acquisition: z.object({
        includedMicrocredits: microcredits,
        tariffVersion: z.enum(["deepseek-pro-v1", "chareh-v1"]),
        policy: z.object({ version: z.string() }),
      }),
    }),
  }),
});
export const creditOffers = z.object({
  subscriptionSalesEnabled: z.boolean(),
  topupSalesEnabled: z.boolean(),
  upgradesEnabled: z.boolean(),
  plans: z.array(
    z.object({
      id: z.enum(["pro", "plus", "gold"]),
      name: z.string(),
      priceToman: z.number(),
      includedMicrocredits: microcredits,
      projects: z.number(),
      maxSeats: z.number(),
    }),
  ),
});
const key = z.string().min(1).max(200);
const walletId = z.string().uuid();
const decimalCount = z.string().regex(/^(0|[1-9]\d*)$/);
const usageTotals = z.object({
  modelCalls: decimalCount,
  cachedInputTokens: decimalCount,
  uncachedInputTokens: decimalCount,
  outputTokens: decimalCount,
  reasoningTokens: decimalCount,
  totalTokens: decimalCount,
  chargedMicrocredits: decimalCount,
});
export const usageRun = z.object({
  version: z.literal("usage_run_v1"),
  asOf: z.string().datetime({ offset: true }),
  runId: z.string().uuid(),
  userId: z.string().uuid(),
  teamId: z.string().uuid().nullable(),
  status: z.string(),
  startedAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  accountingVersion: z.enum(["credits_v1", "raw_tokens"]),
  fundingKind: z.string(),
  totals: usageTotals,
  steps: z.array(
    z.object({
      stepId: z.string().uuid(),
      number: z.number().int().positive(),
      startedAt: z.string().datetime({ offset: true }),
      finishedAt: z.string().datetime({ offset: true }).nullable(),
      status: z.string(),
      usageStatus: z.enum(["confirmed", "unknown", "pending"]),
      accountingVersion: z.enum(["credits_v1", "raw_tokens"]),
      tariffVersion: z.string().nullable(),
      model: z.string().nullable(),
      tariff: z
        .object({
          unit: z.literal("microcredits_per_token"),
          cachedInput: decimalCount,
          uncachedInput: decimalCount,
          output: decimalCount,
        })
        .nullable(),
      cachedInputTokens: decimalCount.nullable(),
      uncachedInputTokens: decimalCount.nullable(),
      outputTokens: decimalCount.nullable(),
      reasoningTokens: decimalCount.nullable(),
      totalTokens: decimalCount.nullable(),
      reserved: decimalCount,
      chargedMicrocredits: decimalCount,
    }),
  ),
});
export type UsageRun = z.infer<typeof usageRun>;
export const creditContracts = {
  ...productContracts,
  manageTeam: defineContract({
    channel: "credits:manage-team",
    input: z.object({ teamId: z.string().uuid() }),
    output: z.void(),
  }),
  usageRun: defineContract({
    channel: "credits:usage-run",
    input: z.object({
      runId: z.string().uuid(),
      teamId: z.string().uuid().optional(),
    }),
    output: usageRun,
  }),
  orders: defineContract({
    channel: "credits:orders",
    input: z.void(),
    output: z.object({
      orders: z.array(
        z.object({
          id: z.string().uuid(),
          team_id: z.string().nullable(),
          number: z.string(),
          status: z.string(),
          total: z.number(),
        }),
      ),
    }),
  }),
  cancel: defineContract({
    channel: "credits:cancel-order",
    input: z.object({ orderId: z.string().uuid(), idempotencyKey: key }),
    output: z.void(),
  }),
  team: defineContract({
    channel: "credits:team",
    input: z.object({ teamId: z.string().uuid() }),
    output: z.object({
      seats: z.number(),
      purchasedSeats: z.number().optional(),
      activeConsumingMembers: z.number().optional(),
      reservedConsumingInvitations: z.number().optional(),
      members: z.array(
        z.object({
          id: z.string().uuid(),
          display_name: z.string(),
          role: z.string(),
        }),
      ),
      invitations: z.array(z.object({ id: z.string().uuid() })),
    }),
  }),
  wallets: defineContract({
    channel: "credits:wallets",
    input: z.void(),
    output: z.array(creditWallet),
  }),
  wallet: defineContract({
    channel: "credits:wallet",
    input: z.object({ walletId }),
    output: walletReport,
  }),
  teams: defineContract({
    channel: "credits:teams",
    input: z.void(),
    output: z.object({
      teams: z.array(
        z.object({
          id: z.string().uuid(),
          name: z.string(),
          role: z.enum(["owner", "admin", "finance", "member", "observer"]),
          usage_enabled: z.boolean().optional(),
        }),
      ),
    }),
  }),
  offers: defineContract({
    channel: "credits:offers",
    input: z.void(),
    output: creditOffers,
  }),
  quote: defineContract({
    channel: "credits:quote",
    input: z.object({
      idempotencyKey: key,
      kind: z.enum(["subscription", "topup", "renewal", "upgrade"]),
      selection: creditSelection,
      paymentToman: z.number().int().optional(),
    }),
    output: creditQuote,
  }),
  order: defineContract({
    channel: "credits:order",
    input: z.object({
      idempotencyKey: key,
      quoteId: z.string().uuid(),
      buyer: z.object({
        name: z.string().min(2).max(300),
        address: z.string().max(1500),
        taxId: z.string().max(100),
      }),
    }),
    output: z.object({
      id: z.string().uuid(),
      status: z.string(),
      total: z.number(),
    }),
  }),
  pay: defineContract({
    channel: "credits:pay",
    input: z.object({ idempotencyKey: key, orderId: z.string().uuid() }),
    output: z.void(),
  }),
  verify: defineContract({
    channel: "credits:verify",
    input: z.object({ idempotencyKey: key, orderId: z.string().uuid() }),
    output: z.object({
      id: z.string().uuid(),
      status: z.string(),
      total: z.number(),
    }),
  }),
  limit: defineContract({
    channel: "credits:limit",
    input: z.object({
      idempotencyKey: key,
      walletId,
      userId: z.string().uuid(),
      expectedRevision: z.number().int().nonnegative().optional(),
      overrideSet: z.boolean(),
      microcredits: microcredits.nullable(),
    }),
    output: z.void(),
  }),
  usage: defineContract({
    channel: "credits:usage",
    input: z.object({
      walletId,
      before: z
        .string()
        .regex(/^[1-9]\d*$/)
        .optional(),
    }),
    output: z.object({
      entries: z.array(
        z.object({
          id: z.string(),
          kind: z.string(),
          microcredits,
          runId: z.string().nullable(),
          userId: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
      nextCursor: z.string().nullable(),
    }),
  }),
  funding: defineContract({
    channel: "credits:funding",
    input: z.void(),
    output: z.object({
      teamId: z.string().uuid().optional(),
      maxSpendMicrocredits: microcredits,
    }),
  }),
  setFunding: defineContract({
    channel: "credits:set-funding",
    input: z.object({
      teamId: z.string().uuid().optional(),
      maxSpendMicrocredits: microcredits,
    }),
    output: z.void(),
  }),
};
export const creditClient = createClient(creditContracts);
export type CreditWallet = z.infer<typeof creditWallet>;
export type WalletReport = z.infer<typeof walletReport>;
export type CreditQuote = z.infer<typeof creditQuote>;

export function creditText(value: string): string {
  const n = BigInt(value);
  const fraction = (n % 1000000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${(n / 1000000n).toLocaleString()}${fraction ? `.${fraction}` : ""}`;
}
