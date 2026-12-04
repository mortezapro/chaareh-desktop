import { z } from "zod";
export const ConsoleEntrySchema = z.object({
  level: z.enum(["info", "warn", "error"]),
  type: z.enum(["server", "client", "edge-function", "network-requests"]),
  message: z.string(),
  timestamp: z.number(),
  sourceName: z.string().optional(),
  appId: z.number(),
  runtimeBoundary: z.enum(["start", "restart", "rebuild"]).optional(),
});

export type ConsoleEntry = z.infer<typeof ConsoleEntrySchema>;
