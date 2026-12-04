import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";

export const CodexSubscriptionStatusSchema = z.object({
  available: z.boolean(),
  authenticated: z.boolean(),
  planType: z.string().nullable(),
  email: z.string().nullable(),
  error: z.string().nullable(),
});
export const CodexSubscriptionModelSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  isDefault: z.boolean(),
  inputModalities: z.array(z.string()),
  reasoningEfforts: z.array(z.string()),
  defaultReasoningEffort: z.string().nullable(),
});
export const codexSubscriptionContracts = {
  getStatus: defineContract({
    channel: "codex-subscription:get-status",
    input: z.void(),
    output: CodexSubscriptionStatusSchema,
  }),
  startLogin: defineContract({
    channel: "codex-subscription:start-login",
    input: z.void(),
    output: z.object({ loginId: z.string() }),
  }),
  cancelLogin: defineContract({
    channel: "codex-subscription:cancel-login",
    input: z.object({ loginId: z.string().min(1) }),
    output: z.void(),
  }),
  logout: defineContract({
    channel: "codex-subscription:logout",
    input: z.void(),
    output: z.void(),
  }),
  listModels: defineContract({
    channel: "codex-subscription:list-models",
    input: z.void(),
    output: z.array(CodexSubscriptionModelSchema),
  }),
  getRateLimits: defineContract({
    channel: "codex-subscription:get-rate-limits",
    input: z.void(),
    output: z.unknown(),
  }),
} as const;
export const codexSubscriptionClient = createClient(codexSubscriptionContracts);
