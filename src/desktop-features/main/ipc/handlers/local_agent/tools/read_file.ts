import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { z } from "zod";
import { ToolDefinition, AgentContext, escapeXmlAttr } from "./types";
import { safeJoin } from "@/ipc/utils/path_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  assertcharehInternalAccessAllowed,
  resolveTargetAppPath,
} from "./resolve_app_context";
import { resolveAttachmentLogicalPath } from "@/ipc/utils/media_path_utils";
import {
  AGENT_READ_FILE_TRUNCATION_NOTICE,
  boundAgentReadFileContent,
  readContainedTextFile,
  readTextFileLines,
} from "@/ipc/utils/bounded_text_file";
import { SANDBOX_READ_FILE_LIMIT_BYTES } from "@/ipc/utils/sandbox/limits";
import {
  isDotenvFilePath,
  redactDotenvValues,
  selectTextLineRange,
} from "@/utils/dotenv_redaction";

export const DEFAULT_AGENT_READ_LINES = 160;

function nextPageNotice(nextLine: number, snapshot: string) {
  return `\n\n[Partial file snapshot ${snapshot}. More lines remain. Read the relevant range next using start_line_one_indexed=${nextLine} and end_line_one_indexed_inclusive=${nextLine + DEFAULT_AGENT_READ_LINES - 1}; use grep/code_search to locate symbols. This excerpt is not the entire file.]`;
}

function boundedWithNotice(content: string, notice: string) {
  const bounded = boundAgentReadFileContent(content + notice);
  return bounded.truncated
    ? bounded.content + AGENT_READ_FILE_TRUNCATION_NOTICE
    : bounded.content;
}

export const readFileSchema = z
  .object({
    path: z.string().describe("The file path to read"),
    app_name: z
      .string()
      .optional()
      .describe(
        "Optional. Name of a referenced app (from `@app:Name` mentions in the user's prompt) to read from instead of the current app. Omit to read from the current app.",
      ),
    start_line_one_indexed: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        "The one-indexed line number to start reading from (inclusive).",
      ),
    end_line_one_indexed_inclusive: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("The one-indexed line number to end reading at (inclusive)."),
  })
  .refine(
    (data) => {
      if (
        data.start_line_one_indexed != null &&
        data.end_line_one_indexed_inclusive != null
      ) {
        return (
          data.start_line_one_indexed <= data.end_line_one_indexed_inclusive
        );
      }
      return true;
    },
    {
      message:
        "start_line_one_indexed must be <= end_line_one_indexed_inclusive",
    },
  );

export const readFileTool: ToolDefinition<z.infer<typeof readFileSchema>> = {
  name: "read_file",
  description: `Read the content of a file from the codebase or an attachment path such as attachments:notes.txt.

- Search for relevant symbols with grep/code_search, then request their line range with surrounding context.
- Without an explicit end line, returns at most ${DEFAULT_AGENT_READ_LINES} lines starting at start_line_one_indexed (default 1). A partial result tells you how to continue; expand before editing if context is insufficient.
- Batch independent file reads when several files are concretely likely to be useful.`,
  inputSchema: readFileSchema,
  defaultConsent: "always",

  getConsentPreview: (args) => {
    const location = args.app_name
      ? `${args.app_name}:${args.path}`
      : args.path;
    const start = args.start_line_one_indexed;
    const end = args.end_line_one_indexed_inclusive;
    if (start != null && end != null) {
      return `Read ${location} (lines ${start}-${end})`;
    } else if (start != null) {
      return `Read ${location} (from line ${start})`;
    } else if (end != null) {
      return `Read ${location} (to line ${end})`;
    }
    return `Read ${location}`;
  },

  buildXml: (args, _isComplete) => {
    if (!args.path) return undefined;
    const attrs = [`path="${escapeXmlAttr(args.path)}"`];
    if (args.app_name) {
      attrs.push(`app_name="${escapeXmlAttr(args.app_name)}"`);
    }
    if (args.start_line_one_indexed != null) {
      attrs.push(
        `start_line="${escapeXmlAttr(String(args.start_line_one_indexed))}"`,
      );
    }
    if (args.end_line_one_indexed_inclusive != null) {
      attrs.push(
        `end_line="${escapeXmlAttr(String(args.end_line_one_indexed_inclusive))}"`,
      );
    }
    return `<chareh-read ${attrs.join(" ")}></chareh-read>`;
  },

  execute: async (args, ctx: AgentContext) => {
    const startLine = args.start_line_one_indexed ?? 1;
    const endLine =
      args.end_line_one_indexed_inclusive ??
      startLine + DEFAULT_AGENT_READ_LINES - 1;
    const targetAppPath = resolveTargetAppPath(ctx, args.app_name);
    let fullFilePath: string;
    if (args.path.startsWith("attachments:")) {
      const attachment = await resolveAttachmentLogicalPath(
        targetAppPath,
        args.path,
      );
      if (!attachment) {
        const appContext = args.app_name ? ` (in app: ${args.app_name})` : "";
        throw new charehError(
          `Attachment does not exist: ${args.path}${appContext}`,
          charehErrorKind.NotFound,
        );
      }
      fullFilePath = attachment.filePath;
    } else {
      fullFilePath = safeJoin(targetAppPath, args.path);
    }

    assertcharehInternalAccessAllowed({
      targetAppPath,
      fullFilePath,
      appName: args.app_name,
    });

    const displayPath = args.app_name
      ? `${args.path} (in app: ${args.app_name})`
      : args.path;

    let canonicalFilePath = fullFilePath;
    try {
      canonicalFilePath = await fs.realpath(fullFilePath);
    } catch {
      // The bounded reader below provides the user-facing filesystem error.
    }
    const shouldRedactDotenv =
      isDotenvFilePath(args.path) || isDotenvFilePath(canonicalFilePath);

    if (shouldRedactDotenv) {
      const source = await readContainedTextFile({
        rootPath: targetAppPath,
        filePath: canonicalFilePath,
        displayPath,
        maxBytes: SANDBOX_READ_FILE_LIMIT_BYTES,
        validateRealPath: (realPath, realRootPath) =>
          assertcharehInternalAccessAllowed({
            targetAppPath: realRootPath,
            fullFilePath: realPath,
            appName: args.app_name,
          }),
      });
      const redacted = redactDotenvValues(source);
      const selected = selectTextLineRange(
        redacted,
        args.start_line_one_indexed,
        endLine,
      );
      const bounded = boundAgentReadFileContent(selected);
      return bounded.truncated
        ? bounded.content + AGENT_READ_FILE_TRUNCATION_NOTICE
        : boundedWithNotice(
            bounded.content,
            args.end_line_one_indexed_inclusive == null &&
              redacted.replace(/\n$/, "").split("\n").length > endLine
              ? nextPageNotice(
                  endLine + 1,
                  createHash("sha256")
                    .update(redacted)
                    .digest("hex")
                    .slice(0, 16),
                )
              : "",
          );
    }

    const result = await readTextFileLines({
      rootPath: targetAppPath,
      filePath: fullFilePath,
      displayPath,
      startLine,
      endLineInclusive: endLine,
      includeMetadata: true,
      validateRealPath: (realPath, realRootPath) =>
        assertcharehInternalAccessAllowed({
          targetAppPath: realRootPath,
          fullFilePath: realPath,
          appName: args.app_name,
        }),
    });

    if (
      !result.truncated &&
      result.range &&
      ctx.toolCallId &&
      args.end_line_one_indexed_inclusive != null
    ) {
      ctx.toolEvidence?.recordFileRange(
        ctx.toolCallId,
        result.range,
        result.content,
      );
    }
    return result.truncated
      ? result.content + AGENT_READ_FILE_TRUNCATION_NOTICE
      : boundedWithNotice(
          result.content,
          args.end_line_one_indexed_inclusive == null && result.range?.nextLine
            ? nextPageNotice(result.range.nextLine, result.range.snapshot)
            : "",
        );
  },
};
