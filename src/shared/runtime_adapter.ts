import { z } from "zod";

export const RuntimeFrameworkSchema = z.enum([
  "node",
  "laravel",
  "aspnet",
  "django",
  "fastapi",
  "flask",
  "starlette",
]);
export type RuntimeFramework = z.infer<typeof RuntimeFrameworkSchema>;

/** Declarative hints only: executable names and shell commands are not accepted. */
export const RuntimeAdapterConfigSchema = z
  .object({
    framework: RuntimeFrameworkSchema,
    workingDirectory: z.string().min(1).max(1024).optional(),
    project: z.string().min(1).max(1024).optional(),
    entrypoint: z
      .string()
      .regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*:[A-Za-z_]\w*$/)
      .max(256)
      .optional(),
    factory: z.boolean().optional(),
    reload: z.boolean().optional(),
  })
  .strict();

export const RuntimeAdapterInfoSchema = z.object({
  framework: RuntimeFrameworkSchema,
  label: z.string(),
  requiresNode: z.boolean(),
});

export type RuntimeAdapterConfig = z.infer<typeof RuntimeAdapterConfigSchema>;
