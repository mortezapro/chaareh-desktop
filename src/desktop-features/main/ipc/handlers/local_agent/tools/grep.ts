import { z } from "zod";
import { spawn } from "node:child_process";
import {
  ToolDefinition,
  AgentContext,
  escapeXmlAttr,
  escapeXmlContent,
} from "./types";
import {
  getRgExecutablePath,
  MAX_FILE_SEARCH_SIZE,
  RIPGREP_EXCLUDED_GLOBS,
} from "@/ipc/utils/ripgrep_utils";
import {
  chareh_INTERNAL_RIPGREP_EXCLUDE,
  resolveTargetAppPath,
} from "./resolve_app_context";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { isDotenvFilePath } from "@/utils/dotenv_redaction";
import log from "electron-log";

const logger = log.scope("grep");

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 250;
const MAX_LINE_LENGTH = 500;
const MAX_CONTEXT_LINES = 600;
const MAX_CONTEXT_OUTPUT_CHARS = 48_000;

const grepSchema = z.object({
  query: z
    .string()
    .describe(
      "The regex pattern to search for, or the exact text when literal is true",
    ),
  app_name: z
    .string()
    .optional()
    .describe(
      "Optional. Name of a referenced app (from `@app:Name` mentions in the user's prompt) to search in instead of the current app. Omit to search the current app.",
    ),
  include_pattern: z
    .string()
    .optional()
    .describe(
      "Glob pattern for files to include (e.g. '*.ts' for TypeScript files)",
    ),
  exclude_pattern: z
    .string()
    .optional()
    .describe("Glob pattern for files to exclude"),
  include_ignored: z
    .boolean()
    .optional()
    .describe(
      "Whether to include git-ignored and hidden files/directories such as node_modules (default: false). Use include_pattern to keep this scoped.",
    ),
  case_sensitive: z
    .boolean()
    .optional()
    .describe("Whether the search should be case sensitive (default: false)"),
  literal: z
    .boolean()
    .optional()
    .describe(
      "Search query as exact text instead of a regex. Use this for symbols or snippets containing punctuation such as createBooking({, route paths, JSX tags, or import strings.",
    ),
  context_lines: z
    .number()
    .int()
    .min(0)
    .max(40)
    .optional()
    .describe(
      "Read surrounding lines in the same call. Defaults to 12 for literal identifiers and 0 otherwise. Set 0 explicitly for matching lines only.",
    ),
  limit: z
    .number()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(
      `Maximum number of matches to return (default: ${DEFAULT_LIMIT}, max: ${MAX_LIMIT}). Use include_pattern to narrow results if limit is reached.`,
    ),
});

interface RipgrepMatch {
  path: string;
  lineNumber: number;
  lineText: string;
}

class RipgrepError extends Error {
  constructor(
    message: string,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "RipgrepError";
  }
}

function buildGrepAttributes(
  args: Partial<z.infer<typeof grepSchema>>,
  count?: number,
  totalCount?: number,
): string {
  const attrs: string[] = [];
  if (args.query) {
    attrs.push(`query="${escapeXmlAttr(args.query)}"`);
  }
  if (args.app_name) {
    attrs.push(`app_name="${escapeXmlAttr(args.app_name)}"`);
  }
  if (args.include_pattern) {
    attrs.push(`include="${escapeXmlAttr(args.include_pattern)}"`);
  }
  if (args.exclude_pattern) {
    attrs.push(`exclude="${escapeXmlAttr(args.exclude_pattern)}"`);
  }
  if (args.include_ignored) {
    attrs.push(`include_ignored="true"`);
  }
  if (args.case_sensitive) {
    attrs.push(`case-sensitive="true"`);
  }
  if (args.literal) {
    attrs.push(`literal="true"`);
  }
  if (args.context_lines) {
    attrs.push(`context-lines="${args.context_lines}"`);
  }
  if (count !== undefined) {
    attrs.push(`count="${count}"`);
  }
  if (totalCount !== undefined && totalCount > (count ?? 0)) {
    attrs.push(`total="${totalCount}"`);
    attrs.push(`truncated="true"`);
  }
  return attrs.join(" ");
}

function truncateLineText(text: string): string {
  if (text.length <= MAX_LINE_LENGTH) {
    return text;
  }
  return text.slice(0, MAX_LINE_LENGTH) + "...";
}

export function normalizeRipgrepMatchPath(matchPath: string): string {
  return matchPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

async function runRipgrep({
  appPath,
  query,
  includePat,
  excludePat,
  includeIgnored,
  caseSensitive,
  literal,
  maxMatches,
  excludecharehFolder,
  contextLines,
}: {
  appPath: string;
  query: string;
  includePat?: string;
  excludePat?: string;
  includeIgnored?: boolean;
  caseSensitive?: boolean;
  literal?: boolean;
  maxMatches?: number;
  excludecharehFolder?: boolean;
  contextLines?: number;
}): Promise<{
  matches: RipgrepMatch[];
  context: RipgrepMatch[];
  contextTruncated: boolean;
  stoppedEarly: boolean;
}> {
  return new Promise((resolve, reject) => {
    const results: RipgrepMatch[] = [];
    const context: RipgrepMatch[] = [];
    let contextTruncated = false;
    let stoppedEarly = false;
    const args: string[] = [
      "--json",
      "--no-config",
      "--max-filesize",
      `${MAX_FILE_SEARCH_SIZE}`,
    ];

    if (includeIgnored) {
      args.push("--no-ignore", "--hidden");
    }

    // Case sensitivity: default is case-insensitive
    if (!caseSensitive) {
      args.push("--ignore-case");
    }

    if (literal) {
      args.push("--fixed-strings");
    }
    if (contextLines) {
      args.push("--context", String(contextLines));
    }

    // Include pattern (skip no-op "*" which would override exclusion globs
    // and .gitignore rules since --glob always takes precedence over ignore logic)
    if (includePat && includePat !== "*") {
      args.push("--glob", includePat);
    }

    // Exclude pattern
    if (excludePat) {
      args.push("--glob", `!${excludePat}`);
    }

    // Exclusion globs come LAST so they always take precedence over any
    // include pattern (later --glob flags override earlier ones in ripgrep)
    const exclusionGlobs = includeIgnored
      ? RIPGREP_EXCLUDED_GLOBS.filter((glob) => glob === "!.git/**")
      : RIPGREP_EXCLUDED_GLOBS;
    args.push(...exclusionGlobs.flatMap((glob) => ["--glob", glob]));

    if (excludecharehFolder) {
      args.push("--glob", chareh_INTERNAL_RIPGREP_EXCLUDE);
    }

    args.push("--", query, ".");

    const rg = spawn(getRgExecutablePath(), args, { cwd: appPath });
    let buffer = "";
    let stderr = "";

    rg.stdout.on("data", (data) => {
      if (stoppedEarly) {
        return;
      }

      buffer += data.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          if (
            (event.type !== "match" && event.type !== "context") ||
            !event.data
          ) {
            continue;
          }

          const matchPath = event.data.path?.text as string;
          if (!matchPath) continue;

          const lineText = event.data.lines?.text as string;
          const lineNumber = event.data.line_number as number;

          if (typeof lineText !== "string" || typeof lineNumber !== "number") {
            continue;
          }

          const normalizedPath = normalizeRipgrepMatchPath(matchPath);
          if (isDotenvFilePath(normalizedPath)) {
            continue;
          }

          if (event.type === "context") {
            if (context.length < MAX_CONTEXT_LINES) {
              context.push({
                path: normalizedPath,
                lineNumber,
                lineText: truncateLineText(lineText.replace(/\r?\n$/, "")),
              });
            } else {
              contextTruncated = true;
            }
            continue;
          }

          if (maxMatches !== undefined && results.length >= maxMatches) {
            stoppedEarly = true;
            rg.kill();
            break;
          }

          results.push({
            path: normalizedPath,
            lineNumber,
            lineText: lineText.replace(/\r?\n$/, ""),
          });

          if (maxMatches !== undefined && results.length >= maxMatches) {
            stoppedEarly = true;
            rg.kill();
            break;
          }
        } catch {
          // Skip malformed JSON lines
        }
      }
    });

    rg.stderr.on("data", (data) => {
      const text = data.toString();
      stderr += text;
      logger.warn("ripgrep stderr", text);
    });

    rg.on("close", (code) => {
      if (stoppedEarly) {
        resolve({ matches: results, context, contextTruncated, stoppedEarly });
        return;
      }

      // rg exits with code 1 when no matches are found; treat as success
      if (code !== 0 && code !== 1) {
        reject(new RipgrepError(`ripgrep exited with code ${code}`, stderr));
        return;
      }
      resolve({ matches: results, context, contextTruncated, stoppedEarly });
    });

    rg.on("error", (error) => {
      reject(error);
    });
  });
}

export const grepTool: ToolDefinition<z.infer<typeof grepSchema>> = {
  name: "grep",
  description: `Search for a regex pattern or exact literal text in the codebase using ripgrep.

- Returns matching lines with file paths and line numbers
- Exact identifier searches with literal=true include nearby code by default. Set context_lines=0 for matches only, or choose a different excerpt size. Expand with read_file when needed.
- When excerpts are requested, suggested follow-up line ranges are based on match positions.
- By default, the search is case-insensitive
- Use literal=true for exact symbols/snippets with punctuation, e.g. createBooking({, import strings, route paths, or JSX tags
- Use include_pattern to filter by file type (e.g. '*.tsx')
- Use exclude_pattern to skip certain files (e.g. '*.test.ts')
- Use include_ignored=true to search git-ignored and hidden files/directories such as node_modules. Pair it with include_pattern to keep searches scoped.
- Results are limited to ${DEFAULT_LIMIT} matches by default (max ${MAX_LIMIT}). If results are truncated, narrow your search with include_pattern or a more specific query.`,
  inputSchema: grepSchema,
  defaultConsent: "always",

  getConsentPreview: (args) => {
    let preview = `Search for "${args.query}"`;
    if (args.include_pattern) {
      preview += ` in ${args.include_pattern}`;
    }
    if (args.include_ignored) {
      preview += " including ignored files";
    }
    if (args.literal) {
      preview += " as literal text";
    }
    if (args.app_name) {
      preview += ` (app: ${args.app_name})`;
    }
    return preview;
  },

  buildXml: (args, isComplete) => {
    // When complete, return undefined so execute's onXmlComplete provides the final XML
    if (isComplete) {
      return undefined;
    }

    if (!args.query) return undefined;
    const attrs = buildGrepAttributes(args);
    return `<chareh-grep ${attrs}>Searching...</chareh-grep>`;
  },

  execute: async (args, ctx: AgentContext) => {
    const targetAppPath = resolveTargetAppPath(ctx, args.app_name);
    const includePatWasWildcard = args.include_pattern === "*";
    const contextLines =
      args.context_lines ??
      (args.literal && /^[A-Za-z_$][\w$]*$/.test(args.query) ? 12 : 0);
    const limit = Math.min(
      args.limit ?? (contextLines > 0 ? 6 : DEFAULT_LIMIT),
      MAX_LIMIT,
    );

    // `literal` is an explicit opt-in only: when set we search fixed strings,
    // otherwise the query is always treated as a regex (the historical
    // behavior). We never infer literal from the query's shape.
    let allMatches: RipgrepMatch[];
    let stoppedEarly: boolean;
    let context: RipgrepMatch[];
    let contextTruncated: boolean;
    try {
      const result = await runRipgrep({
        appPath: targetAppPath,
        query: args.query,
        includePat: args.include_pattern,
        excludePat: args.exclude_pattern,
        includeIgnored: args.include_ignored,
        caseSensitive: args.case_sensitive,
        literal: args.literal,
        maxMatches:
          args.include_ignored || contextLines > 0 ? limit + 1 : undefined,
        excludecharehFolder: Boolean(args.app_name),
        contextLines,
      });
      allMatches = result.matches;
      stoppedEarly = result.stoppedEarly;
      context = result.context;
      contextTruncated = result.contextTruncated;
    } catch (error) {
      // A bad regex is thrown as a clear, regex-specific error (with a hint to
      // retry with literal=true) rather than silently re-running the query as a
      // literal search. This preserves the historical "invalid regex fails"
      // behavior, just with a more actionable message.
      if (
        !args.literal &&
        error instanceof RipgrepError &&
        isRegexParseError(error.stderr)
      ) {
        throw new charehError(
          formatRegexParseError(args.query, error.stderr),
          charehErrorKind.Validation,
        );
      }
      throw error;
    }

    const totalCount = allMatches.length;
    // Sort for deterministic output (ripgrep's parallel execution can produce varying order)
    const sortedMatches = [...allMatches].sort(
      (a, b) => a.path.localeCompare(b.path) || a.lineNumber - b.lineNumber,
    );
    const matches = sortedMatches.slice(0, limit);
    const wasTruncated = stoppedEarly || totalCount > limit;

    const attrs = buildGrepAttributes(args, matches.length, totalCount);

    if (matches.length === 0) {
      ctx.onXmlComplete(
        `<chareh-grep ${attrs}>No matches found.</chareh-grep>`,
      );
      return "No matches found.";
    }

    // Format output: path:line: content (with truncated line text)
    let lines = matches.map(
      (m) => `${m.path}:${m.lineNumber}: ${truncateLineText(m.lineText)}`,
    );
    if (contextLines > 0) {
      const matchingLines = new Set(
        matches.map((match) => JSON.stringify([match.path, match.lineNumber])),
      );
      const excerpts = new Map<string, RipgrepMatch>();
      for (const line of [...context, ...matches]) {
        if (
          matches.some(
            (match) =>
              match.path === line.path &&
              Math.abs(match.lineNumber - line.lineNumber) <= contextLines,
          )
        ) {
          excerpts.set(JSON.stringify([line.path, line.lineNumber]), line);
        }
      }
      // Spend the excerpt budget on match evidence before surrounding lines.
      let outputChars = lines.reduce(
        (total, line) => total + line.length + 1,
        0,
      );
      lines = [];
      for (const line of [...excerpts.values()].sort(
        (a, b) => a.path.localeCompare(b.path) || a.lineNumber - b.lineNumber,
      )) {
        const marker = matchingLines.has(
          JSON.stringify([line.path, line.lineNumber]),
        )
          ? ":"
          : "-";
        const formatted = `${line.path}:${line.lineNumber}${marker} ${truncateLineText(line.lineText)}`;
        if (marker === "-") {
          if (outputChars + formatted.length + 1 > MAX_CONTEXT_OUTPUT_CHARS) {
            contextTruncated = true;
            continue;
          }
          outputChars += formatted.length + 1;
        }
        lines.push(formatted);
      }
    }
    let resultText = lines.join("\n");
    if (contextLines > 0) {
      resultText +=
        "\n\n[Matching lines use ':' after the line number; surrounding lines use '-'. These are file excerpts. Expand the relevant range with read_file if needed before editing.]";
      const ranges: { path: string; start: number; end: number }[] = [];
      const padding = Math.max(15, contextLines + 10);
      for (const match of matches) {
        const start = Math.max(1, match.lineNumber - padding);
        const end = match.lineNumber + padding;
        const previous = ranges.at(-1);
        if (
          previous?.path === match.path &&
          start <= previous.end &&
          end - previous.start < 160
        ) {
          previous.end = end;
        } else {
          ranges.push({ path: match.path, start, end });
        }
      }
      resultText +=
        "\n[Suggested read ranges (inclusive, may end at EOF): " +
        ranges
          .slice(0, 6)
          .map(
            ({ path, start, end }) => `${JSON.stringify(path)}:${start}-${end}`,
          )
          .join(", ") +
        "]";
      if (contextTruncated || stoppedEarly) {
        resultText +=
          "\n[Some surrounding context may be omitted. Narrow the query or read the relevant file range.]";
      }
    }

    // Add truncation notice for the AI
    if (wasTruncated) {
      const totalText = stoppedEarly ? `at least ${totalCount}` : totalCount;
      resultText += `\n\n[TRUNCATED: Showing ${matches.length} of ${totalText} matches. Use include_pattern to narrow your search (e.g., include_pattern="*.tsx") or use a more specific query.]`;
    }

    // Warn the LLM that "*" was ignored so it doesn't retry with the same pattern
    if (includePatWasWildcard) {
      resultText += `\n\n[NOTE: include_pattern="*" was ignored because it matches all files including git-ignored files! Omit include_pattern to search all files, or use a specific glob like "*.ts".]`;
    }
    ctx.onXmlComplete(
      `<chareh-grep ${attrs}>\n${escapeXmlContent(resultText)}\n</chareh-grep>`,
    );

    return resultText;
  },
};

function isRegexParseError(stderr: string): boolean {
  return stderr.includes("regex parse error");
}

function formatRegexParseError(query: string, stderr: string): string {
  const diagnostic = stderr
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .slice(0, 5)
    .join("\n");
  return [
    `Invalid regex pattern: ${query}`,
    "",
    diagnostic,
    "",
    "Use a simpler escaped regex or split this into separate grep calls for each literal term.",
    "If you are looking for exact text with punctuation, retry with literal=true.",
  ].join("\n");
}
