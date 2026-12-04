import { db } from "@/db";
import { apps, chats, messages } from "@/db/schema";
import { desc, eq, like } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import type { AppFileSearchResult } from "@/ipc/types/app";
import path from "node:path";
import { spawn } from "node:child_process";
import { getcharehAppPath } from "@/paths/paths";
import { normalizePath } from "../../../../shared/normalizePath";
import type { AppSearchResult } from "@/lib/schemas";
import {
  getRgExecutablePath,
  MAX_FILE_SEARCH_SIZE,
  RIPGREP_EXCLUDED_GLOBS,
} from "@/ipc/utils/ripgrep_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { AppContractHandler, LegacyAppHandler } from "./handler_types";
import { buildSnippetFromMatch } from "./search_snippets";
import { logger } from "./logging";

export async function searchAppFilesWithRipgrep({
  appPath,
  query,
}: {
  appPath: string;
  query: string;
}): Promise<AppFileSearchResult[]> {
  return new Promise((resolve, reject) => {
    const results = new Map<string, AppFileSearchResult>();
    const args = [
      "--json",
      "--no-config",
      "--ignore-case",
      "--fixed-strings",
      "--max-filesize",
      `${MAX_FILE_SEARCH_SIZE}`,
      ...RIPGREP_EXCLUDED_GLOBS.flatMap((glob) => ["--glob", glob]),
      query,
      ".",
    ];

    const rg = spawn(getRgExecutablePath(), args, { cwd: appPath });
    let buffer = "";

    rg.stdout.on("data", (data) => {
      buffer += data.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          if (event.type !== "match" || !event.data) {
            continue;
          }

          const matchPath = event.data.path?.text as string;
          if (!matchPath) continue;

          const absolutePath = path.isAbsolute(matchPath)
            ? matchPath
            : path.join(appPath, matchPath);
          const relativePath = normalizePath(
            path.relative(appPath, absolutePath),
          );
          if (relativePath.startsWith("..")) {
            continue; // outside app directory
          }

          const lineText = event.data.lines?.text as string;
          const lineNumber = event.data.line_number as number;
          const submatch = event.data.submatches?.[0];
          if (
            typeof lineText !== "string" ||
            typeof lineNumber !== "number" ||
            !submatch
          ) {
            continue;
          }

          const snippet = buildSnippetFromMatch({
            lineText,
            start: submatch.start,
            end: submatch.end,
            lineNumber,
          });

          const existing = results.get(relativePath);
          if (!existing) {
            results.set(relativePath, {
              path: relativePath,
              matchesContent: true,
              snippets: [snippet],
            });
          } else {
            // Add snippet to existing result if it doesn't already exist (avoid duplicates)
            if (!existing.snippets) {
              existing.snippets = [];
            }
            // Only add if this line number isn't already in the snippets
            const existingLine = existing.snippets.find(
              (s) => s.line === snippet.line,
            );
            if (!existingLine) {
              existing.snippets.push(snippet);
            }
          }
        } catch (error) {
          logger.warn("Failed to parse ripgrep output line:", line, error);
        }
      }
    });

    rg.stderr.on("data", (data) => {
      const message = data.toString();
      if (message.toLowerCase().includes("binary file skipped")) {
        return;
      }
      logger.debug("ripgrep stderr:", message);
    });

    rg.on("close", (code) => {
      // rg exits with code 1 when no matches are found; treat as success
      if (code !== 0 && code !== 1) {
        reject(new Error(`ripgrep exited with code ${code}`));
        return;
      }
      resolve(Array.from(results.values()));
    });

    rg.on("error", (error) => {
      reject(error);
    });
  });
}

export const handleSearchAppFiles: AppContractHandler<
  typeof appContracts.searchAppFiles
> = async (_, params) => {
  const { appId, query } = params;
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return [];
  }

  const appRecord = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });

  if (!appRecord) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  const appPath = getcharehAppPath(appRecord.path);

  // Search file contents with ripgrep
  const contentMatches = await searchAppFilesWithRipgrep({
    appPath,
    query: trimmedQuery,
  });

  return contentMatches;
};

export const handleSearchApp: LegacyAppHandler = async (
  _,
  searchQuery: string,
): Promise<AppSearchResult[]> => {
  // Use parameterized query to prevent SQL injection
  const pattern = `%${searchQuery.replace(/[%_]/g, "\\$&")}%`;

  // 1) Apps whose name matches
  const appNameMatches = await db
    .select({
      id: apps.id,
      name: apps.name,
      createdAt: apps.createdAt,
    })
    .from(apps)
    .where(like(apps.name, pattern))
    .orderBy(desc(apps.createdAt));

  const appNameMatchesResult: AppSearchResult[] = appNameMatches.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.createdAt,
    matchedChatTitle: null,
    matchedChatMessage: null,
  }));

  // 2) Apps whose chat title matches
  const chatTitleMatches = await db
    .select({
      id: apps.id,
      name: apps.name,
      createdAt: apps.createdAt,
      matchedChatTitle: chats.title,
    })
    .from(apps)
    .innerJoin(chats, eq(apps.id, chats.appId))
    .where(like(chats.title, pattern))
    .orderBy(desc(apps.createdAt));

  const chatTitleMatchesResult: AppSearchResult[] = chatTitleMatches.map(
    (r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt,
      matchedChatTitle: r.matchedChatTitle,
      matchedChatMessage: null,
    }),
  );

  // 3) Apps whose chat message content matches
  const chatMessageMatches = await db
    .select({
      id: apps.id,
      name: apps.name,
      createdAt: apps.createdAt,
      matchedChatTitle: chats.title,
      matchedChatMessage: messages.content,
    })
    .from(apps)
    .innerJoin(chats, eq(apps.id, chats.appId))
    .innerJoin(messages, eq(chats.id, messages.chatId))
    .where(like(messages.content, pattern))
    .orderBy(desc(apps.createdAt));

  // Flatten and dedupe by app id
  const allMatches: AppSearchResult[] = [
    ...appNameMatchesResult,
    ...chatTitleMatchesResult,
    ...chatMessageMatches,
  ];
  const uniqueApps = Array.from(
    new Map(allMatches.map((app) => [app.id, app])).values(),
  );

  // Sort newest apps first
  uniqueApps.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return uniqueApps;
};
