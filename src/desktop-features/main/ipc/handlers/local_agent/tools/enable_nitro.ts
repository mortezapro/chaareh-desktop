import { z } from "zod";

import { ToolDefinition, AgentContext } from "./types";
import { ExecuteAddDependencyError } from "@/ipc/processors/executeAddDependency";
import { ensureNitroOnViteApp } from "@/ipc/utils/nitro_setup";
import { trackAppMutation } from "./tool_invocation";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";

const enableNitroSchema = z.object({
  reason: z
    .string()
    .describe(
      "One sentence explaining why server-side code is needed for this prompt.",
    ),
});

const ENABLE_NITRO_DESCRIPTION = `Add a Nitro server layer to a Vite project for API routes, server-only secrets and database access. For database requests call add_integration first; database setup prepares Nitro automatically. Use this tool for other server-side needs.`;

export const enableNitroTool: ToolDefinition<
  z.infer<typeof enableNitroSchema>
> = {
  name: "enable_nitro",
  description: ENABLE_NITRO_DESCRIPTION,
  inputSchema: enableNitroSchema,
  defaultConsent: "always",
  modifiesState: true,
  isEnabled: (ctx) => ctx.frameworkType === "vite",

  getConsentPreview: (args) => `Add Nitro server layer (${args.reason})`,

  shouldTrackMutation: (_args, result) =>
    result.startsWith("Nitro server layer added"),

  buildXml: () => `<chareh-enable-nitro></chareh-enable-nitro>`,

  execute: async (_args, ctx: AgentContext) => {
    // Belt-and-suspenders: `isEnabled` already filters this tool out when
    // the framework is already "vite-nitro", but we re-check here in case the
    // LLM tries to call it twice in the same turn (e.g. parallel tool calls or
    // a retry) since `ctx.frameworkType` is updated below after install.
    if (ctx.frameworkType === "vite-nitro") {
      return "Nitro is already enabled for this app. Skipping setup.";
    }

    try {
      const result = await appOperationCoordinator.run(
        {
          appId: ctx.appId,
          operation: "install the Local Agent Nitro integration",
          resources: [readAppResource("app-path"), "repository-worktree"],
          refuseWhenRecording: "enable Nitro",
        },
        () => ensureNitroOnViteApp(ctx.appPath),
      );
      for (const warningMessage of result.warningMessages) {
        ctx.onWarningMessage?.(warningMessage);
      }
      ctx.frameworkType = "vite-nitro";
    } catch (error) {
      if (error instanceof ExecuteAddDependencyError) {
        for (const warningMessage of error.warningMessages) {
          ctx.onWarningMessage?.(warningMessage);
        }
        trackAppMutation(
          ctx,
          "enable_nitro",
          error.completedPackages.length > 0,
          error.completedPackages.length > 0,
        );
      }
      throw error;
    }

    return "Nitro server layer added: vite.config.ts has been updated with the Nitro plugin, nitro.config.ts and server/routes/api/ have been created, the nitro package has been installed, and AI_RULES.md has been updated with Nitro conventions. Write the requested API route(s) under server/routes/api/ following the 'Nitro Server Layer' conventions in AI_RULES.md.";
  },
};
