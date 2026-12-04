import type { ModelMessage } from "ai";
import {
  parseAiMessagesJson,
  type DbMessageForParsing,
} from "@/ipc/utils/ai_messages_utils";
import { getPostCompactionMessages } from "@/ipc/handlers/compaction/compaction_utils";
import { escapeXmlContent } from "./tools/types";

export function appendGitReminderToUserMessage(
  parsed: ModelMessage[],
  reminder: string,
): ModelMessage[] | null {
  let userMessageIndex = -1;
  for (let index = parsed.length - 1; index >= 0; index--) {
    const message = parsed[index];
    if (
      message.role === "user" &&
      (typeof message.content === "string" || Array.isArray(message.content))
    ) {
      userMessageIndex = index;
      break;
    }
  }
  if (userMessageIndex === -1) {
    return null;
  }

  const userMessage = parsed[userMessageIndex];
  if (userMessage.role !== "user") {
    return null;
  }
  const content =
    typeof userMessage.content === "string"
      ? `${userMessage.content}\n\n${reminder}`
      : [...userMessage.content, { type: "text" as const, text: reminder }];

  return [
    ...parsed.slice(0, userMessageIndex),
    { ...userMessage, content },
    ...parsed.slice(userMessageIndex + 1),
  ];
}

export function buildGitReminder(
  message:
    | Pick<DbMessageForParsing, "commitHash" | "sourceCommitHash">
    | undefined,
): string | null {
  return message?.commitHash
    ? `<system-reminder>Previous assistant message created commit: ${escapeXmlContent(message.commitHash)}.</system-reminder>`
    : message?.sourceCommitHash
      ? `<system-reminder>Previous assistant message created no commit. Repository commit before that message: ${escapeXmlContent(message.sourceCommitHash)}.</system-reminder>`
      : null;
}

export function buildChatMessageHistory(
  chatMessages: Array<
    DbMessageForParsing & {
      isCompactionSummary: boolean | null;
      createdAt: Date;
    }
  >,
  options?: { excludeMessageIds?: Set<number> },
): ModelMessage[] {
  const excludedIds = options?.excludeMessageIds;
  const relevantMessages = getPostCompactionMessages(chatMessages);
  const reorderedMessages = [...relevantMessages];

  // For mid-turn compaction, keep the summary immediately after the triggering
  // user message so subsequent turns reflect that compaction happened before
  // post-compaction tool-loop steps.
  for (const summary of [...reorderedMessages].filter(
    (message) => message.isCompactionSummary,
  )) {
    const summaryIndex = reorderedMessages.findIndex(
      (m) => m.id === summary.id,
    );
    if (summaryIndex < 0) {
      continue;
    }

    const triggeringUser = [...reorderedMessages]
      .filter((m) => m.role === "user" && m.id < summary.id)
      .sort((a, b) => b.id - a.id)[0];
    if (!triggeringUser) {
      continue;
    }

    const triggeringUserIndex = reorderedMessages.findIndex(
      (m) => m.id === triggeringUser.id,
    );
    if (triggeringUserIndex < 0) {
      continue;
    }

    const isMidTurnSummary =
      summary.createdAt.getTime() >= triggeringUser.createdAt.getTime();
    if (!isMidTurnSummary || summaryIndex === triggeringUserIndex + 1) {
      continue;
    }

    reorderedMessages.splice(summaryIndex, 1);
    const targetIndex = Math.min(
      triggeringUserIndex + 1,
      reorderedMessages.length,
    );
    reorderedMessages.splice(targetIndex, 0, summary);
  }

  const filtered = reorderedMessages
    .filter((msg) => !excludedIds?.has(msg.id))
    .filter((msg) => msg.content || msg.aiMessagesJson);

  const history: ModelMessage[] = [];
  const retainedMessageIds = new Set(relevantMessages.map(({ id }) => id));
  const firstRetainedUserId = relevantMessages
    .filter(({ role }) => role === "user")
    .reduce<number | null>(
      (lowestId, { id }) =>
        lowestId === null || id < lowestId ? id : lowestId,
      null,
    );
  const precedingAssistant =
    firstRetainedUserId === null
      ? undefined
      : chatMessages
          .filter(
            (message) =>
              message.role === "assistant" &&
              !message.isCompactionSummary &&
              message.id < firstRetainedUserId &&
              !retainedMessageIds.has(message.id),
          )
          .sort((a, b) => b.id - a.id)[0];
  let pendingReminder = buildGitReminder(precedingAssistant);

  for (const msg of filtered) {
    let parsed = parseAiMessagesJson(msg);
    if (pendingReminder && msg.role === "user") {
      const withReminders = appendGitReminderToUserMessage(
        parsed,
        pendingReminder,
      );
      if (withReminders) {
        parsed = withReminders;
        pendingReminder = null;
      }
    }
    history.push(...parsed);

    if (msg.role !== "assistant") {
      continue;
    }
    if (!msg.isCompactionSummary) {
      pendingReminder = buildGitReminder(msg);
    }
  }

  return history;
}

/**
 * Append a `<system-reminder>` to the latest user message listing referenced
 * apps so the agent knows which registered read-only tools accept `app_name`.
 * Mutates the last user message in-place to avoid copying unrelated parts of
 * the history.
 */
export function injectReferencedAppsReminder(
  messageHistory: ModelMessage[],
  referencedApps: readonly { appName: string }[],
  options: {
    codeExplorerAvailable: boolean;
    registeredToolNames: ReadonlySet<string>;
  },
): void {
  const list = referencedApps.map(({ appName }) => `\`${appName}\``).join(", ");
  const referencedAppToolNames = [
    "read_file",
    "list_files",
    "grep",
    "code_search",
  ].filter((toolName) => options.registeredToolNames.has(toolName));
  const toolGuidance = referencedAppToolNames
    .map((toolName) => `\`${toolName}\``)
    .join(", ");
  const explorerGuidance = options.codeExplorerAvailable
    ? " You may assign an Explorer to inspect a referenced app; name that app explicitly in the assignment, and the child must pass `app_name` to its read tools."
    : "";
  const reminder = `\n\n<system-reminder>\nThe user has mentioned the following apps in their prompt: ${list}. These apps are separate from the current app and are READ-ONLY. To inspect them, pass the app name as the \`app_name\` parameter to registered read-only tools (${toolGuidance}); matching is case-insensitive. Write tools cannot target these apps. Omit \`app_name\` to operate on the current app.${explorerGuidance}\n</system-reminder>`;

  for (let i = messageHistory.length - 1; i >= 0; i--) {
    const msg = messageHistory[i];
    if (msg.role !== "user") continue;
    if (typeof msg.content === "string") {
      messageHistory[i] = { ...msg, content: msg.content + reminder };
    } else {
      messageHistory[i] = {
        ...msg,
        content: [...msg.content, { type: "text", text: reminder }],
      };
    }
    return;
  }
}

export function getMidTurnCompactionSummaryIds(
  chatMessages: Array<{
    id: number;
    role: string;
    createdAt: Date;
    isCompactionSummary: boolean | null;
  }>,
): Set<number> {
  const hiddenIds = new Set<number>();

  for (const summary of chatMessages.filter((m) => m.isCompactionSummary)) {
    const triggeringUserMessage = [...chatMessages]
      .filter((m) => m.role === "user" && m.id < summary.id)
      .sort((a, b) => b.id - a.id)[0];

    if (!triggeringUserMessage) {
      continue;
    }

    if (
      summary.createdAt.getTime() >= triggeringUserMessage.createdAt.getTime()
    ) {
      hiddenIds.add(summary.id);
    }
  }

  return hiddenIds;
}

export function getMessageText(message: ModelMessage): string {
  if (typeof message.content === "string") {
    return message.content;
  }
  if (!Array.isArray(message.content)) {
    return "";
  }
  return message.content
    .map((part) =>
      part && typeof part === "object" && "text" in part
        ? String(part.text)
        : "",
    )
    .join("\n");
}
