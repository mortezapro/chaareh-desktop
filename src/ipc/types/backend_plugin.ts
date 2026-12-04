import { z } from "zod";
import { defineContract, createClient } from "../contracts/core";

// =============================================================================
// Managed backend plugin schemas
//
// The backend is the source of truth for plugin manifests, feature flags,
// connection state, settings, resources, actions, and MCP tools. Chaareh only
// consumes these snapshots and exposes a provider-neutral renderer API.
// Credentials and OAuth tokens never cross into the renderer.
// =============================================================================

const JsonObjectSchema = z.record(z.string(), z.unknown());

export const BackendPluginConnectionSchema = z
  .object({
    state: z.string(),
    supportsOAuth: z.boolean(),
    supportsDisconnect: z.boolean(),
  })
  .strict();

export const BackendPluginCapabilitySchema = z
  .object({
    id: z.string(),
    label: z.string(),
    kind: z.enum(["read", "mutation"]),
    requiredScopes: z.array(z.string()).optional(),
  })
  .strict();

export const BackendPluginActionSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    kind: z.enum(["read", "mutation"]),
    input: JsonObjectSchema,
    output: JsonObjectSchema,
    requiredScopes: z.array(z.string()).optional(),
    consent: z.string().optional(),
  })
  .strict();

export const BackendPluginMcpManifestSchema = z
  .object({
    enabled: z.boolean(),
    tools: z.array(JsonObjectSchema),
  })
  .strict();

export const BackendPluginManifestSchema = z
  .object({
    slug: z.string(),
    version: z.string(),
    name: z.string(),
    description: z.string(),
    icon: z.string().optional(),
    category: z.string(),
    status: z.string(),
    enabled: z.boolean(),
    connection: BackendPluginConnectionSchema,
    settings: z
      .object({
        schema: JsonObjectSchema,
        ui: JsonObjectSchema,
      })
      .strict(),
    capabilities: z.array(BackendPluginCapabilitySchema),
    actions: z
      .array(BackendPluginActionSchema)
      .nullable()
      .transform((v) => v ?? []),
    mcp: BackendPluginMcpManifestSchema,
  })
  .strict();

export type BackendPluginManifest = z.infer<typeof BackendPluginManifestSchema>;

export const BackendPluginCatalogSchema = z
  .object({
    version: z.string(),
    updatedAt: z.string(),
    expiresAt: z.string(),
    plugins: z.array(BackendPluginManifestSchema),
    featureFlags: z.record(z.string(), z.boolean()).optional(),
    offlineSafe: z.boolean().optional(),
  })
  .strict();

export type BackendPluginCatalog = z.infer<typeof BackendPluginCatalogSchema>;

export const BackendPluginDetailSchema = z
  .object({
    plugin: BackendPluginManifestSchema,
    featureFlags: z.record(z.string(), z.boolean()).optional(),
  })
  .strict();

export type BackendPluginDetail = z.infer<typeof BackendPluginDetailSchema>;

export const BackendPluginStateSchema = z
  .object({
    slug: z.string(),
    enabled: z.boolean(),
    connection: BackendPluginConnectionSchema,
    updatedAt: z.string(),
  })
  .strict();

export type BackendPluginState = z.infer<typeof BackendPluginStateSchema>;

export const BackendPluginCapabilitiesSchema = z
  .object({
    capabilities: z.array(BackendPluginCapabilitySchema),
    actions: z.array(BackendPluginActionSchema),
    mcp: BackendPluginMcpManifestSchema,
  })
  .strict();

export type BackendPluginCapabilities = z.infer<
  typeof BackendPluginCapabilitiesSchema
>;

export const BackendPluginSettingsSchema = z
  .object({
    settings: JsonObjectSchema,
    version: z.number().int().nonnegative().optional(),
  })
  .strict();

export type BackendPluginSettings = z.infer<typeof BackendPluginSettingsSchema>;

export const BackendPluginResourceResultSchema = z.record(
  z.string(),
  z.unknown(),
);

export type BackendPluginResourceResult = z.infer<
  typeof BackendPluginResourceResultSchema
>;

export const BackendPluginActionResultSchema = z
  .object({
    plugin: z.string(),
    action: z.string(),
    status: z.string(),
    result: z.unknown(),
  })
  .strict();

export type BackendPluginActionResult = z.infer<
  typeof BackendPluginActionResultSchema
>;

export const BackendPluginMcpToolsSchema = z
  .object({
    tools: z.array(JsonObjectSchema),
  })
  .strict();

export type BackendPluginMcpTools = z.infer<typeof BackendPluginMcpToolsSchema>;

export const BackendPluginConnectPayloadSchema = z.object({
  state: z.string().optional(),
  authorizationUrl: z.string().url().optional(),
  requiresSettings: z.boolean().optional(),
});

export type BackendPluginConnectPayload = z.infer<
  typeof BackendPluginConnectPayloadSchema
>;

export const BackendPluginConnectResultSchema = z
  .object({
    connection: BackendPluginConnectPayloadSchema,
    plugin: BackendPluginStateSchema,
  })
  .strict();

export type BackendPluginConnectResult = z.infer<
  typeof BackendPluginConnectResultSchema
>;

// =============================================================================
// Contracts
// =============================================================================

const backendPluginInvalidation = () =>
  [
    { family: "backend-plugin-catalog" },
    { family: "backend-plugin-detail" },
    { family: "backend-plugin-status" },
    { family: "backend-plugin-capabilities" },
    { family: "backend-plugin-settings" },
  ] as const;

export const backendPluginContracts = {
  listCatalog: defineContract({
    channel: "backend-plugin:list-catalog",
    input: z.void(),
    output: BackendPluginCatalogSchema,
  }),

  getDetail: defineContract({
    channel: "backend-plugin:get-detail",
    input: z.string().min(1),
    output: BackendPluginDetailSchema,
  }),

  getStatus: defineContract({
    channel: "backend-plugin:get-status",
    input: z.string().min(1),
    output: BackendPluginStateSchema,
  }),

  getCapabilities: defineContract({
    channel: "backend-plugin:get-capabilities",
    input: z.string().min(1),
    output: BackendPluginCapabilitiesSchema,
  }),

  getSettings: defineContract({
    channel: "backend-plugin:get-settings",
    input: z.string().min(1),
    output: BackendPluginSettingsSchema,
  }),

  updateSettings: defineContract({
    channel: "backend-plugin:update-settings",
    input: z.object({
      slug: z.string().min(1),
      settings: JsonObjectSchema,
    }),
    output: BackendPluginSettingsSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  testSettings: defineContract({
    channel: "backend-plugin:test-settings",
    input: z.object({
      slug: z.string().min(1),
      settings: JsonObjectSchema.optional(),
    }),
    output: JsonObjectSchema,
  }),

  enable: defineContract({
    channel: "backend-plugin:enable",
    input: z.string().min(1),
    output: BackendPluginStateSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  disable: defineContract({
    channel: "backend-plugin:disable",
    input: z.string().min(1),
    output: BackendPluginStateSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  connect: defineContract({
    channel: "backend-plugin:connect",
    input: z.object({
      slug: z.string().min(1),
      input: JsonObjectSchema.optional(),
    }),
    output: BackendPluginConnectResultSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  disconnect: defineContract({
    channel: "backend-plugin:disconnect",
    input: z.string().min(1),
    output: BackendPluginStateSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  refresh: defineContract({
    channel: "backend-plugin:refresh",
    input: z.string().min(1),
    output: BackendPluginStateSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  getResource: defineContract({
    channel: "backend-plugin:get-resource",
    input: z.object({
      slug: z.string().min(1),
      resource: z.string().min(1),
      query: z.record(z.string(), z.string()).optional(),
    }),
    output: BackendPluginResourceResultSchema,
  }),

  executeAction: defineContract({
    channel: "backend-plugin:execute-action",
    input: z.object({
      slug: z.string().min(1),
      action: z.string().min(1),
      input: JsonObjectSchema.optional(),
      consentGranted: z.boolean().default(false),
    }),
    output: BackendPluginActionResultSchema,
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),

  listMcpTools: defineContract({
    channel: "backend-plugin:list-mcp-tools",
    input: z.string().min(1),
    output: BackendPluginMcpToolsSchema,
  }),

  executeMcpTool: defineContract({
    channel: "backend-plugin:execute-mcp-tool",
    input: z.object({
      tool: z.string().min(1),
      input: JsonObjectSchema.optional(),
    }),
    output: z.unknown(),
    invalidates: backendPluginInvalidation,
    originHandles: backendPluginInvalidation,
  }),
} as const;

export const backendPluginClient = createClient(backendPluginContracts);
