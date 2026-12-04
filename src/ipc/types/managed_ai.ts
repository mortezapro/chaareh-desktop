import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";
import { microcredits } from "./credits";
import {
  MANAGED_ADVANCED_MODEL_ID,
  MANAGED_FAST_MODEL_ID,
} from "../../shared/managed_models";
const managedModelId = z.enum([
  MANAGED_ADVANCED_MODEL_ID,
  MANAGED_FAST_MODEL_ID,
]);
export const cloudConversation = z.object({
  id: z.string().uuid(),
  title: z.string(),
  archived: z.boolean(),
  version: z.number(),
  updated: z.string(),
  parentId: z.string().optional(),
});
export const cloudRun = z.object({
  accounting: z
    .object({
      confirmedInputTokens: z.number().nonnegative(),
      confirmedOutputTokens: z.number().nonnegative(),
      activeReservations: z.number().int().nonnegative(),
      unknownSteps: z.number().int().nonnegative(),
      unknownReleasedSteps: z.number().int().nonnegative(),
    })
    .optional(),
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  status: z.string(),
  deadline: z.string().datetime({ offset: true }),
  resumeBefore: z.string().datetime({ offset: true }).optional(),
  step: z.number(),
  lastEventId: z.number().optional(),
  errorCode: z.string().optional(),
  canExecuteTools: z.boolean().optional(),
  accountingVersion: z.enum(["raw_tokens", "credits_v1"]).optional(),
  unit: z.enum(["raw_tokens", "credits"]).optional(),
  walletId: z.string().uuid().optional(),
  maxSpendMicrocredits: microcredits.optional(),
  usedMicrocredits: microcredits.optional(),
  reservedMicrocredits: microcredits.optional(),
});
export const managedAIContracts = {
  models: defineContract({
    channel: "managed-ai:models",
    input: z.void(),
    output: z.object({
      models: z.array(z.object({ id: z.string(), displayName: z.string() })),
      generationEnabled: z.boolean(),
    }),
  }),
  usage: defineContract({
    channel: "managed-ai:usage",
    input: z.void(),
    output: z.array(
      z.object({
        subscriptionId: z.string().uuid(),
        teamId: z.string().nullable(),
        kind: z.enum(["paid", "welcome", "gift"]),
        remaining: z.number(),
        reserved: z.number(),
        limit: z.number(),
        used: z.number(),
        endsAt: z.string(),
        status: z.string(),
        accountingVersion: z.string().optional(),
        unit: z.string().optional(),
      }),
    ),
  }),
  preview: defineContract({
    channel: "managed-ai:preview",
    input: z.object({
      conversationId: z.string().uuid().optional(),
      start: z.object({
        model: managedModelId.optional(),
        customSpendingCap: z.boolean().optional(),
        content: z.string().min(1).max(100000),
        context: z.string().optional(),
        teamId: z.string().uuid().nullable().optional(),
        maxSpendMicrocredits: microcredits.optional(),
        maxTokens: z.number().int().positive().optional(),
      }),
    }),
    output: z.object({
      accountingVersion: z.enum(["raw_tokens", "credits_v1"]),
      unit: z.enum(["raw_tokens", "credits"]),
      teamId: z.string().uuid().nullable(),
      walletId: z.string().uuid().nullable(),
      fundingKind: z.string(),
      asOf: z.string().datetime({ offset: true }),
      estimatedInputTokens: z.string().regex(/^(0|[1-9]\d*)$/),
      estimatedMinMicrocredits: microcredits.nullable(),
      estimatedMaxMicrocredits: microcredits.nullable(),
      maxSpendMicrocredits: microcredits.nullable(),
      tariffVersion: z.string().nullable(),
      availableMicrocredits: microcredits.nullable(),
      reservedMicrocredits: microcredits.nullable(),
      authorizedMicrocredits: microcredits.nullable(),
      memberRemainingMicrocredits: microcredits.nullable(),
      warningPolicy: z.object({
        version: z.literal("budget_preview_v1"),
        percent: z.number().int().min(1).max(100),
      }),
      warnings: z.array(
        z.enum([
          "large_context",
          "insufficient_credits",
          "member_limit",
          "run_budget_paused",
          "run_cap_pressure",
          "balance_pressure",
          "member_limit_pressure",
        ]),
      ),
      estimateOnly: z.literal(true),
    }),
  }),
  list: defineContract({
    channel: "managed-ai:list",
    input: z.void(),
    output: z.object({ conversations: z.array(cloudConversation) }),
  }),
  messages: defineContract({
    channel: "managed-ai:messages",
    input: z.object({ conversationId: z.string().uuid() }),
    output: z.object({
      conversation: cloudConversation,
      messages: z.array(
        z.object({
          id: z.string().uuid(),
          sequence: z.number(),
          message: z.object({
            role: z.string(),
            content: z.string(),
            reasoning_content: z.string().optional(),
          }),
          created: z.string(),
        }),
      ),
    }),
  }),
  create: defineContract({
    channel: "managed-ai:create",
    input: z.object({ title: z.string().min(1).max(80) }),
    output: cloudConversation,
  }),
  start: defineContract({
    channel: "managed-ai:start",
    input: z.object({
      model: managedModelId.optional(),
      customSpendingCap: z.boolean().optional(),
      conversationId: z.string().uuid(),
      content: z.string().min(1).max(100000),
      expectedVersion: z.number().int().nonnegative(),
      teamId: z.string().uuid().nullable().optional(),
      maxSpendMicrocredits: microcredits.optional(),
    }),
    output: cloudRun,
  }),
  run: defineContract({
    channel: "managed-ai:run",
    input: z.object({ runId: z.string().uuid() }),
    output: cloudRun,
  }),
  activeRuns: defineContract({
    channel: "managed-ai:active-runs",
    input: z.void(),
    output: z.object({ runs: z.array(cloudRun) }),
  }),
  increaseCap: defineContract({
    channel: "managed-ai:increase-cap",
    input: z.object({
      runId: z.string().uuid(),
      maxSpendMicrocredits: microcredits,
      idempotencyKey: z.string().min(1).max(200),
    }),
    output: cloudRun,
  }),
  cancel: defineContract({
    channel: "managed-ai:cancel",
    input: z.object({ runId: z.string().uuid() }),
    output: z.void(),
  }),
  remove: defineContract({
    channel: "managed-ai:remove",
    input: z.object({ conversationId: z.string().uuid() }),
    output: z.void(),
  }),
  importLocal: defineContract({
    channel: "managed-ai:import-local",
    input: z.object({ chatId: z.number().int().positive() }),
    output: cloudConversation,
  }),
};
export const managedAIClient = createClient(managedAIContracts);
