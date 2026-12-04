import { z } from "zod";
import { createClient, defineContract } from "../contracts/core";
import {
  DATABASE_PROVIDERS,
  DATABASE_ENVIRONMENTS,
} from "../../shared/project_database";

export const DatabaseConnectionSchema = z
  .object({
    provider: z.enum(DATABASE_PROVIDERS),
    filename: z.string().min(1).max(4096).optional(),
    host: z.string().min(1).max(253).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    database: z.string().min(1).max(255).optional(),
    username: z.string().min(1).max(255).optional(),
    password: z.string().max(4096).optional(),
    tls: z.boolean().optional(),
    ca: z.string().max(65536).optional(),
  })
  .strict()
  .superRefine((config, ctx) => {
    const required =
      config.provider === "sqlite"
        ? ["filename"]
        : ["host", "database", "username"];
    for (const key of required) {
      if (!config[key as keyof typeof config])
        ctx.addIssue({ code: "custom", path: [key], message: "Required" });
    }
    for (const value of Object.values(config)) {
      if (typeof value === "string" && value.includes("\0"))
        ctx.addIssue({ code: "custom", message: "Null bytes are not allowed" });
    }
  });
export const DatabasePublicConnectionSchema = z.object({
  environment: z.enum(DATABASE_ENVIRONMENTS),
  config: DatabaseConnectionSchema,
  hasPassword: z.boolean(),
});
const scope = z.object({
  appId: z.number().int().positive(),
  environment: z.enum(DATABASE_ENVIRONMENTS).default("development"),
});
const invalidates = () => [{ family: "apps" }] as const;
export const databaseContracts = {
  list: defineContract({
    channel: "database:list",
    input: z.object({ appId: z.number().int().positive() }),
    output: z.object({
      connections: z.array(DatabasePublicConnectionSchema),
      needsReconnect: z.boolean(),
    }),
  }),
  testConnection: defineContract({
    channel: "database:test",
    input: scope.extend({ config: DatabaseConnectionSchema }),
    output: z.object({ ok: z.boolean() }),
  }),
  connect: defineContract({
    channel: "database:connect",
    input: scope.extend({ config: DatabaseConnectionSchema }),
    output: DatabasePublicConnectionSchema,
    invalidates,
  }),
  disconnect: defineContract({
    channel: "database:disconnect",
    input: scope,
    output: z.void(),
    invalidates,
  }),
  schema: defineContract({
    channel: "database:schema",
    input: scope.extend({ tableName: z.string().max(255).optional() }),
    output: z.string(),
  }),
  previewMigrations: defineContract({
    channel: "database:preview-migrations",
    input: scope,
    output: z.array(
      z.object({
        checksum: z.string(),
        sql: z.string(),
        state: z.enum(["new", "pending", "applied", "failed"]),
      }),
    ),
  }),
  applyMigration: defineContract({
    channel: "database:apply-migration",
    input: scope.extend({ checksum: z.string().regex(/^[a-f0-9]{64}$/) }),
    output: z.void(),
    invalidates,
  }),
};
export const databaseClient = createClient(databaseContracts);
