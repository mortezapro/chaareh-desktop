import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";

export const ProjectIntegrationProviderSchema = z.enum([
  "zarinpal",
  "melipayamak",
  "liara",
  "arvancloud",
]);
export type ProjectIntegrationProvider = z.infer<
  typeof ProjectIntegrationProviderSchema
>;

export const ProjectIntegrationStatusSchema = z.enum([
  "not_configured",
  "connected",
  "connection_failed",
  "disabled",
  "needs_attention",
]);

export const ProjectIntegrationSchema = z
  .object({
    id: z.string().optional(),
    provider: ProjectIntegrationProviderSchema,
    enabled: z.boolean(),
    settings: z.record(z.string(), z.unknown()),
    status: ProjectIntegrationStatusSchema,
    hasSecret: z.boolean(),
    createdAt: z.coerce.string().optional(),
    updatedAt: z.coerce.string().optional(),
  })
  .strict();
export type ProjectIntegration = z.infer<typeof ProjectIntegrationSchema>;

export const ProjectDeploymentStatusSchema = z.enum([
  "queued",
  "provisioning",
  "deploying",
  "ready",
  "failed",
  "needs_dns",
  "canceled",
]);
export const ProjectDeploymentSchema = z
  .object({
    id: z.string(),
    provider: z.enum(["liara", "arvancloud"]),
    status: ProjectDeploymentStatusSchema,
    targetUrl: z.string().nullable().optional(),
    errorCode: z.string().nullable().optional(),
    providerDeploymentId: z.string().optional(),
    configuration: z.record(z.string(), z.unknown()).optional(),
    createdAt: z.coerce.string().optional(),
    updatedAt: z.coerce.string().optional(),
  })
  .strict();
export type ProjectDeployment = z.infer<typeof ProjectDeploymentSchema>;

const invalidation = () => [{ family: "apps" }] as const;

export const projectIntegrationContracts = {
  list: defineContract({
    channel: "project-integration:list",
    input: z.object({ appId: z.number().int().positive() }),
    output: z.object({ integrations: z.array(ProjectIntegrationSchema) }),
  }),
  get: defineContract({
    channel: "project-integration:get",
    input: z.object({
      appId: z.number().int().positive(),
      provider: ProjectIntegrationProviderSchema,
    }),
    output: ProjectIntegrationSchema,
  }),
  save: defineContract({
    channel: "project-integration:save",
    input: z.object({
      appId: z.number().int().positive(),
      provider: ProjectIntegrationProviderSchema,
      input: z.record(z.string(), z.unknown()),
    }),
    output: ProjectIntegrationSchema,
    invalidates: invalidation,
    originHandles: invalidation,
  }),
  test: defineContract({
    channel: "project-integration:test",
    input: z.object({
      appId: z.number().int().positive(),
      provider: ProjectIntegrationProviderSchema,
    }),
    output: z.object({
      ok: z.boolean(),
      status: ProjectIntegrationStatusSchema,
    }),
    invalidates: invalidation,
    originHandles: invalidation,
  }),
  remove: defineContract({
    channel: "project-integration:remove",
    input: z.object({
      appId: z.number().int().positive(),
      provider: ProjectIntegrationProviderSchema,
    }),
    output: z.void(),
    invalidates: invalidation,
    originHandles: invalidation,
  }),
  listDeployments: defineContract({
    channel: "project-deployment:list",
    input: z.object({ appId: z.number().int().positive() }),
    output: z.object({ deployments: z.array(ProjectDeploymentSchema) }),
  }),
  createDeployment: defineContract({
    channel: "project-deployment:create",
    input: z.object({
      appId: z.number().int().positive(),
      input: z.record(z.string(), z.unknown()),
    }),
    output: ProjectDeploymentSchema,
    invalidates: invalidation,
    originHandles: invalidation,
  }),
  refreshDeployment: defineContract({
    channel: "project-deployment:refresh",
    input: z.object({
      appId: z.number().int().positive(),
      deploymentId: z.string(),
    }),
    output: ProjectDeploymentSchema,
  }),
  retryDeployment: defineContract({
    channel: "project-deployment:retry",
    input: z.object({
      appId: z.number().int().positive(),
      deploymentId: z.string(),
    }),
    output: ProjectDeploymentSchema,
    invalidates: invalidation,
  }),
  cancelDeployment: defineContract({
    channel: "project-deployment:cancel",
    input: z.object({
      appId: z.number().int().positive(),
      deploymentId: z.string(),
    }),
    output: ProjectDeploymentSchema,
    invalidates: invalidation,
  }),
  rollbackDeployment: defineContract({
    channel: "project-deployment:rollback",
    input: z.object({
      appId: z.number().int().positive(),
      deploymentId: z.string(),
    }),
    output: ProjectDeploymentSchema,
    invalidates: invalidation,
  }),
  deploymentLogs: defineContract({
    channel: "project-deployment:logs",
    input: z.object({
      appId: z.number().int().positive(),
      deploymentId: z.string(),
    }),
    output: z.object({
      deploymentId: z.string(),
      provider: z.enum(["liara", "arvancloud"]),
      logs: z.unknown(),
    }),
  }),
} as const;

export const projectIntegrationClient = createClient(
  projectIntegrationContracts,
);
