import { z } from "zod";
import { defineContract } from "../contracts/core";

const decimal = z
  .string()
  .regex(/^(0|[1-9]\d*)$/)
  .max(30);
const id = z.string().uuid();
const revision = z.number().int().nonnegative();
export const productFeedback = z.object({
  runId: id,
  revision,
  category: z.enum(["completed", "partial", "failed"]).nullable(),
  comment: z.string().refine((v) => Array.from(v).length <= 1000),
  deleted: z.boolean(),
});
export const productOnboarding = z.object({
  dismissed: z.boolean(),
  revision,
  asOf: z.string(),
  firstRunCompleted: z.boolean(),
  hasPaidSubscription: z.boolean(),
  availableMicrocredits: decimal,
  welcome: z
    .object({
      totalTokens: decimal,
      usedTokens: decimal,
      reservedTokens: decimal,
      expiresAt: z.string(),
      active: z.boolean(),
      dailyLimitTokens: decimal,
      dailyUsedTokens: decimal,
      dailyReservedTokens: decimal,
      dailyResetAt: z.string(),
    })
    .nullable(),
});
export const productInbox = z.object({
  unread: decimal,
  items: z
    .array(
      z.object({
        id: decimal,
        kind: z.string(),
        scopeId: id,
        referenceId: id,
        teamId: id.nullable(),
        threshold: z.number().int().nullable(),
        periodStart: z.string().nullable(),
        periodEnd: z.string().nullable(),
        createdAt: z.string(),
        readAt: z.string().nullable(),
      }),
    )
    .max(20),
});
export const productStatus = z.object({
  asOf: z.string(),
  components: z
    .array(
      z.object({
        component: z.enum(["ai", "payments", "worker"]),
        state: z.enum(["operational", "degraded", "outage", "unknown"]),
        message: z.string().max(200),
        updatedAt: z.string().nullable(),
        revision,
      }),
    )
    .max(3),
});
export const productContracts = {
  onboarding: defineContract({
    channel: "product:onboarding",
    input: z.void(),
    output: productOnboarding,
  }),
  setOnboarding: defineContract({
    channel: "product:set-onboarding",
    input: z.object({ dismissed: z.boolean(), expectedRevision: revision }),
    output: productOnboarding,
  }),
  feedback: defineContract({
    channel: "product:feedback",
    input: z.object({ runId: id }),
    output: productFeedback,
  }),
  saveFeedback: defineContract({
    channel: "product:save-feedback",
    input: z.object({
      runId: id,
      idempotencyKey: z.string().min(1).max(200),
      category: z.enum(["completed", "partial", "failed"]),
      comment: z.string().refine((v) => Array.from(v).length <= 1000),
      expectedRevision: revision,
      delete: z.boolean(),
    }),
    output: productFeedback,
  }),
  notifications: defineContract({
    channel: "product:notifications",
    input: z.object({ before: decimal.optional() }),
    output: productInbox,
  }),
  readNotification: defineContract({
    channel: "product:read-notification",
    input: z.object({ id: decimal }),
    output: z.object({ read: z.boolean() }),
  }),
  serviceStatus: defineContract({
    channel: "product:status",
    input: z.void(),
    output: productStatus,
  }),
  recoveringRuns: defineContract({
    channel: "product:recovering-runs",
    input: z.void(),
    output: z
      .array(
        z.object({
          runId: id,
          conversationId: id,
          status: z.string(),
          updatedAt: z.string(),
          createdAt: z.string(),
          resumeBefore: z.string().nullable(),
          teamId: id.nullable(),
        }),
      )
      .max(50),
  }),
};
