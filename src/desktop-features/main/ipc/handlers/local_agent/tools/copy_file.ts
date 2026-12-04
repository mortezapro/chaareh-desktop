import { z } from "zod";
import { ToolDefinition, AgentContext, escapeXmlAttr } from "./types";
import { executeCopyFile } from "@/ipc/utils/copy_file_utils";
import { queueCloudSandboxSnapshotSync } from "@/ipc/utils/cloud_sandbox_provider";
import { isPathGitVisible } from "./tool_invocation";

const copyFileSchema = z.object({
  from: z
    .string()
    .describe(
      "The source file path (can be attachments:<name>, a .chareh/media path, or a path relative to the app root)",
    ),
  to: z.string().describe("The destination file path relative to the app root"),
  description: z
    .string()
    .optional()
    .describe("Brief description of why the file is being copied"),
});

export const copyFileTool: ToolDefinition<z.infer<typeof copyFileSchema>> = {
  name: "copy_file",
  description:
    "Copy a file from one location to another. Can copy uploaded attachment files (attachments:<name> or .chareh/media paths) into the codebase, or copy files within the codebase.",
  inputSchema: copyFileSchema,
  defaultConsent: "always",
  modifiesState: true,

  getConsentPreview: (args) => `Copy ${args.from} to ${args.to}`,

  shouldTrackMutation: (_args, result) =>
    result.startsWith("Successfully copied") ||
    result.startsWith("File copied,"),
  shouldTrackFileMutation: async (args, _result, ctx) =>
    isPathGitVisible(ctx, args.to),

  buildXml: (args, _isComplete) => {
    if (!args.from || !args.to) return undefined;
    return `<chareh-copy from="${escapeXmlAttr(args.from)}" to="${escapeXmlAttr(args.to)}" description="${escapeXmlAttr(args.description ?? "")}"></chareh-copy>`;
  },

  execute: async (args, ctx: AgentContext) => {
    await executeCopyFile({ from: args.from, to: args.to, appId: ctx.appId });

    queueCloudSandboxSnapshotSync({
      appId: ctx.appId,
      changedPaths: [args.to],
    });

    return `Successfully copied ${args.from} to ${args.to}`;
  },
};
