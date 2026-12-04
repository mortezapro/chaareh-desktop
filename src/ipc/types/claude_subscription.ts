import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";

export const ClaudeSubscriptionStatusSchema = z.object({
  available: z.boolean(),
  authenticated: z.boolean(),
  authMethod: z.string().nullable(),
  error: z.string().nullable(),
});

export const ClaudeSubscriptionModelSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  reasoningEfforts: z.array(z.string()),
  defaultReasoningEffort: z.string(),
});

export const claudeSubscriptionContracts = {
  getStatus: defineContract({
    channel: "claude-subscription:get-status",
    input: z.void(),
    output: ClaudeSubscriptionStatusSchema,
  }),
  startLogin: defineContract({
    channel: "claude-subscription:start-login",
    input: z.void(),
    output: z.void(),
  }),
  logout: defineContract({
    channel: "claude-subscription:logout",
    input: z.void(),
    output: z.void(),
  }),
  listModels: defineContract({
    channel: "claude-subscription:list-models",
    input: z.void(),
    output: z.array(ClaudeSubscriptionModelSchema),
  }),
} as const;

export const claudeSubscriptionClient = createClient(
  claudeSubscriptionContracts,
);
