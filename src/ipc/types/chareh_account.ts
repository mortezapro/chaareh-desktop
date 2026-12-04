import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";
const status = z.object({
  signedIn: z.boolean(),
  userId: z.string().nullable(),
  workspaceId: z.string().nullable(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  provider: z.string().nullable(),
});
export const charehAccountContracts = {
  status: defineContract({
    channel: "chareh-account:status",
    input: z.void(),
    output: status,
  }),
  startHostedLogin: defineContract({
    channel: "chareh-account:start-hosted-login",
    input: z.object({
      connection: z.enum(["google", "github"]).optional(),
    }),
    output: z.object({ started: z.literal(true) }),
  }),
  requestOTP: defineContract({
    channel: "chareh-account:request-otp",
    input: z.object({ phone: z.string().min(3).max(32) }),
    output: z.object({ accepted: z.literal(true) }),
  }),
  verifyOTP: defineContract({
    channel: "chareh-account:verify-otp",
    input: z.object({
      phone: z.string().min(3).max(32),
      code: z.string().regex(/^\d{6}$/),
      deviceName: z.string().max(120).optional(),
      devicePlatform: z.string().max(80).optional(),
    }),
    output: z.object({ userId: z.string(), workspaceId: z.string() }),
  }),
  logout: defineContract({
    channel: "chareh-account:logout",
    input: z.void(),
    output: z.object({ signedIn: z.literal(false) }),
  }),
  trainingConsent: defineContract({
    channel: "chareh-account:training-consent",
    input: z.void(),
    output: z.object({
      available: z.boolean(),
      enabled: z.boolean(),
      version: z.string(),
    }),
  }),
  setTrainingConsent: defineContract({
    channel: "chareh-account:set-training-consent",
    input: z.object({
      enabled: z.boolean(),
      version: z.string().min(1).max(80),
    }),
    output: z.object({
      available: z.literal(true),
      enabled: z.boolean(),
      version: z.string(),
    }),
  }),
} as const;
export const charehAccountClient = createClient(charehAccountContracts);
