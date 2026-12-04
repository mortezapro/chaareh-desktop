import fs from "node:fs";
import { z } from "zod";
import log from "electron-log";
import {
  ToolDefinition,
  AgentContext,
  escapeXmlAttr,
  escapeXmlContent,
} from "./types";
import { assertMutationPathAllowed, safeJoin } from "@/ipc/utils/path_utils";
import { applySearchReplace } from "@/desktop-features/main/ipc/processors/search_replace_processor";
import { escapeSearchReplaceMarkers } from "@/desktop-features/shared/search_replace_markers";
import { sendTelemetryEvent } from "@/ipc/utils/telemetry";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { queueCloudSandboxSnapshotSync } from "@/ipc/utils/cloud_sandbox_provider";
import { withLock, getFileWriteKey } from "@/ipc/utils/lock_utils";

const logger = log.scope("search_replace");

const replacementSchema = z.object({
  old_string: z.string(),
  new_string: z.string(),
});

const searchReplaceSchema = z
  .object({
    file_path: z
      .string()
      .describe("The path to the file you want to search and replace in."),
    old_string: z
      .string()
      .optional()
      .describe(
        "The text block to replace. Matching is line-based: each line in old_string must match a whole line in the file, not just a substring within a line. To edit part of a line, include the entire original line in old_string and the entire edited line in new_string. The block must be unique within the file.",
      ),
    new_string: z
      .string()
      .optional()
      .describe(
        "The edited text to replace the old_string (must be different from the old_string)",
      ),
    replacements: z
      .array(replacementSchema)
      .min(1)
      .max(20)
      .optional()
      .describe(
        "Apply multiple replacements to this file in order, in one call. Supply this instead of old_string/new_string. All replacements must succeed before the file is written.",
      ),
  })
  .refine(
    (args) =>
      args.replacements !== undefined
        ? args.old_string === undefined && args.new_string === undefined
        : args.old_string !== undefined && args.new_string !== undefined,
    "Supply either old_string and new_string, or replacements, but not both.",
  );

export const searchReplaceTool: ToolDefinition<
  z.infer<typeof searchReplaceSchema>
> = {
  name: "search_replace",
  description: `Use this tool to propose a search and replace operation on an existing file.

Use old_string/new_string for one replacement, or replacements=[{old_string,new_string}, ...] for 1–20 replacements in the same file. Each block replaces one uniquely identified occurrence. A batch is applied in order in memory and the file is written once, after every block succeeds. Matching is line-based: old_string must match whole file lines, not a partial fragment within a line. To edit part of a line, include the entire original line in old_string and the entire edited line in new_string.

CRITICAL REQUIREMENTS FOR USING THIS TOOL:

1. UNIQUENESS: The old_string MUST uniquely identify the specific instance you want to change. This means:
   - Include AT LEAST 3-5 lines of context BEFORE the change point
   - Include AT LEAST 3-5 lines of context AFTER the change point
   - Include all whitespace, indentation, and surrounding code exactly as it appears in the file
   - Do NOT use only a partial fragment of a line. Include the full line containing the change.

2. MULTIPLE CHANGES: Batch known changes to the same file using replacements.
   - Each replacement must uniquely identify its instance with sufficient context
   - For independent changes to different files, issue multiple native calls in the same response

3. VERIFICATION: Before using this tool:
   - If multiple instances exist, gather enough context to uniquely identify each one
   - Prepare each replacement from the file context you already inspected
`,
  inputSchema: searchReplaceSchema,
  defaultConsent: "always",
  modifiesState: true,

  getConsentPreview: (args) => `Edit ${args.file_path}`,

  buildXml: (args, isComplete) => {
    if (!args.file_path) return undefined;

    const replacements = args.replacements ?? [args];
    let xml = `<chareh-search-replace path="${escapeXmlAttr(args.file_path)}" description="">`;
    for (const [index, replacement] of replacements.entries()) {
      const escapedOld = escapeSearchReplaceMarkers(
        replacement.old_string ?? "",
      );
      xml += `\n<<<<<<< SEARCH\n${escapeXmlContent(escapedOld)}`;
      if (replacement.new_string !== undefined) {
        const escapedNew = escapeSearchReplaceMarkers(replacement.new_string);
        xml += `\n=======\n${escapeXmlContent(escapedNew)}`;
      }
      if (isComplete || index < replacements.length - 1) {
        if (replacement.new_string === undefined) {
          xml += "\n=======\n";
        }
        xml += "\n>>>>>>> REPLACE";
      }
    }
    if (isComplete) xml += "\n</chareh-search-replace>";

    return xml;
  },

  execute: async (args, ctx: AgentContext) => {
    const validated = searchReplaceSchema.parse(args);
    const replacements = validated.replacements ?? [
      replacementSchema.parse(validated),
    ];
    if (
      replacements.some(
        (replacement) => replacement.old_string === replacement.new_string,
      )
    ) {
      throw new charehError(
        "old_string and new_string must be different",
        charehErrorKind.Validation,
      );
    }

    const operationPath = await assertMutationPathAllowed({
      appPath: ctx.appPath,
      relativePath: args.file_path,
    });
    const fullFilePath = safeJoin(ctx.appPath, operationPath);

    await withLock(await getFileWriteKey(fullFilePath), async () => {
      ctx.abortSignal?.throwIfAborted();
      if (!fs.existsSync(fullFilePath)) {
        throw new charehError(
          `File does not exist: ${args.file_path}`,
          charehErrorKind.NotFound,
        );
      }

      const original = await fs.promises.readFile(fullFilePath, "utf8");

      const operations = replacements
        .map((replacement) => {
          const escapedOld = escapeSearchReplaceMarkers(replacement.old_string);
          const escapedNew = escapeSearchReplaceMarkers(replacement.new_string);
          return `<<<<<<< SEARCH\n${escapedOld}\n=======\n${escapedNew}\n>>>>>>> REPLACE`;
        })
        .join("\n\n");

      const result = applySearchReplace(original, operations);

      if (!result.success || typeof result.content !== "string") {
        sendTelemetryEvent("local_agent:search_replace:failure", {
          filePath: operationPath,
          error: result.error ?? "unknown",
        });
        throw new Error(
          `Failed to apply search-replace: ${result.error ?? "unknown"}`,
        );
      }

      ctx.abortSignal?.throwIfAborted();
      await fs.promises.writeFile(fullFilePath, result.content);
      logger.log(`Successfully applied search-replace to: ${fullFilePath}`);
      queueCloudSandboxSnapshotSync({
        appId: ctx.appId,
        changedPaths: [operationPath],
      });
      sendTelemetryEvent("local_agent:search_replace:success", {
        filePath: operationPath,
      });
    });

    return `Successfully applied edits to ${args.file_path}`;
  },
};
