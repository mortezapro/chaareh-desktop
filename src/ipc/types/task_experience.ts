import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";
import { managedAIContracts, cloudRun } from "./managed_ai";
import { microcredits } from "./credits";

export const projectDecisionSchema = z.object({
  id: z.string().uuid(),
  category: z.enum([
    "requirement",
    "architecture",
    "design",
    "constraint",
    "open_question",
  ]),
  decision: z.string().trim().min(1).max(2000),
  rationale: z.string().max(2000),
  sourceChatId: z.number().int().positive(),
  sourceMessageId: z.number().int().positive(),
  updatedAt: z.string(),
});
export const taskObservationSchema = z.object({
  phase: z.enum([
    "preparing",
    "approval",
    "queued",
    "generating",
    "editing",
    "checking",
    "reading",
    "reconnecting",
    "budget_paused",
    "stalled",
    "interrupted",
    "finished",
  ]),
  updatedAt: z.string(),
  tool: z.string().optional(),
  completedTools: z.number(),
  error: z.string().optional(),
});
export type TaskObservation = z.infer<typeof taskObservationSchema>;
const chatInput = z.object({ chatId: z.number().int().positive() });
export const tokenBudgetSchema = z.object({
  id: z.string().uuid(),
  profile: z.enum(["light", "normal", "deep"]),
  allowances: z.number(),
  calls: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  reservedInputTokens: z.number().default(0),
  reservedOutputTokens: z.number().default(0),
  unknownInputUpperBound: z.number().nonnegative().default(0),
  unknownOutputUpperBound: z.number().nonnegative().default(0),
  callLimit: z.number(),
  inputLimit: z.number(),
  outputLimit: z.number(),
});
export const taskExperienceContracts = {
  snapshot: defineContract({
    channel: "task-experience:snapshot",
    input: chatInput,
    output: z.object({
      observation: taskObservationSchema.nullable(),
      run: cloudRun.nullable(),
      relatedRuns: z.array(cloudRun),
      recoverable: z.boolean(),
      pendingStart: z.boolean(),
      cap: microcredits,
      tokenBudget: tokenBudgetSchema.nullable().optional(),
      approval: z
        .object({
          id: z.string().uuid(),
          preview: managedAIContracts.preview.output,
          expiresAt: z.string().datetime({ offset: true }).optional(),
        })
        .nullable(),
    }),
  }),
  approve: defineContract({
    channel: "task-experience:approve",
    input: chatInput.extend({
      approvalId: z.string().uuid(),
      approved: z.boolean(),
    }),
    output: z.void(),
  }),
  reestimate: defineContract({
    channel: "task-experience:reestimate",
    input: chatInput.extend({
      approvalId: z.string().uuid(),
      cap: microcredits,
    }),
    output: z.void(),
  }),
  setCap: defineContract({
    channel: "task-experience:set-cap",
    input: chatInput.extend({ cap: microcredits }),
    output: z.void(),
  }),
  increaseCap: defineContract({
    channel: "task-experience:increase-cap",
    input: chatInput.extend({
      runId: z.string().uuid(),
      cap: microcredits,
      idempotencyKey: z.string().min(1).max(200),
    }),
    output: cloudRun,
  }),
  recover: defineContract({
    channel: "task-experience:recover",
    input: chatInput.extend({ runId: z.string().uuid().optional() }),
    output: z.void(),
  }),
  extendTokenBudget: defineContract({
    channel: "task-experience:extend-token-budget",
    input: chatInput.extend({
      runId: z.string().uuid(),
      idempotencyKey: z.string().min(1).max(200),
    }),
    output: cloudRun,
  }),
  cancelRecovery: defineContract({
    channel: "task-experience:cancel-recovery",
    input: chatInput,
    output: z.void(),
  }),
  memory: defineContract({
    channel: "task-experience:memory",
    input: chatInput,
    output: z.object({
      revision: z.number().int(),
      decisions: z.array(projectDecisionSchema),
    }),
  }),
  forget: defineContract({
    channel: "task-experience:forget",
    input: chatInput.extend({
      id: z.string().uuid(),
      revision: z.number().int().nonnegative(),
    }),
    output: z.void(),
  }),
};
export const taskExperienceClient = createClient(taskExperienceContracts);
