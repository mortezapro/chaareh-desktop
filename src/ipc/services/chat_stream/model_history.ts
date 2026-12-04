import { ModelMessage } from "ai";
import { db } from "@/db";
import { chats, messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import log from "electron-log";

import { getAiMessagesJsonIfWithinLimit } from "@/ipc/utils/ai_messages_utils";

import {
  prepareMessageWithAttachments,
  removeNonEssentialTags,
  removecharehTags,
  createCodebasePrompt,
  createOtherAppsCodebasePrompt,
  formatMessagesForSummary,
} from "./content";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function prepareStreamModelHistory(
  bindings: Pick<
    ChatStreamBindings,
    | "isEngineEnabled"
    | "codebaseInfo"
    | "otherAppsCodebaseInfo"
    | "limitedMessageHistory"
    | "mode"
    | "state"
    | "attachmentDeliveryConfig"
    | "willUseLocalAgentStream"
    | "userMessageId"
    | "isSummarizeIntent"
    | "req"
  >,
) {
  const {
    isEngineEnabled,
    codebaseInfo,
    otherAppsCodebaseInfo,
    limitedMessageHistory,
    mode,
    state,
    attachmentDeliveryConfig,
    willUseLocalAgentStream,
    userMessageId,
    isSummarizeIntent,
    req,
  } = bindings;
  const codebasePrefix = isEngineEnabled
    ? // No codebase prefix if engine is set, we will take of it there.
      []
    : ([
        {
          role: "user",
          content: createCodebasePrompt(codebaseInfo),
        },
        {
          role: "assistant",
          content: "OK, got it. I'm ready to help",
        },
      ] as const);

  // If engine is enabled, we will send the other apps codebase info to the engine
  // and process it with smart context.
  const otherCodebasePrefix =
    otherAppsCodebaseInfo && !isEngineEnabled
      ? ([
          {
            role: "user",
            content: createOtherAppsCodebasePrompt(otherAppsCodebaseInfo),
          },
          {
            role: "assistant",
            content: "OK.",
          },
        ] as const)
      : [];

  const limitedHistoryChatMessages = limitedMessageHistory.map((msg) => ({
    role: msg.role as "user" | "assistant" | "system",
    // Why remove thinking tags?
    // Thinking tags are generally not critical for the context
    // and eats up extra tokens.
    content:
      mode.mode === "ask"
        ? removecharehTags(removeNonEssentialTags(msg.content))
        : removeNonEssentialTags(msg.content),
    providerOptions: {
      "chareh-engine": {
        sourceCommitHash: msg.sourceCommitHash,
        commitHash: msg.commitHash,
      },
    },
  }));

  let chatMessages: ModelMessage[] = [
    ...codebasePrefix,
    ...otherCodebasePrefix,
    ...limitedHistoryChatMessages,
  ];

  // Check if the last message should include attachments
  if (chatMessages.length >= 2) {
    const lastUserIndex = chatMessages.length - 2;
    const lastUserMessage = chatMessages[lastUserIndex];
    if (lastUserMessage.role === "user") {
      if (state.attachmentPaths.length > 0) {
        // Replace the last message with one that includes attachments
        chatMessages[lastUserIndex] = await prepareMessageWithAttachments(
          lastUserMessage,
          state.attachmentPaths,
          {
            includeImageAttachments: attachmentDeliveryConfig.includeImageParts,
            inlineTextAttachments:
              attachmentDeliveryConfig.inlineTextAttachments,
          },
        );
      }
      // Save aiMessagesJson for modes that use handleLocalAgentStream
      // (which reads from DB and needs structured image content)

      if (willUseLocalAgentStream) {
        // Insert into DB (with size guard)
        const userAiMessagesJson = getAiMessagesJsonIfWithinLimit([
          chatMessages[lastUserIndex],
        ]);
        if (userAiMessagesJson) {
          await db
            .update(messages)
            .set({ aiMessagesJson: userAiMessagesJson })
            .where(eq(messages.id, userMessageId));
        }
      }
    }
  } else {
    logger.warn("Unexpected number of chat messages:", chatMessages.length);
  }

  if (isSummarizeIntent) {
    const previousChat = await db.query.chats.findFirst({
      where: eq(chats.id, parseInt(req.prompt.split("=")[1])),
      with: {
        messages: {
          orderBy: (messages, { asc }) => [
            asc(messages.createdAt),
            asc(messages.id),
          ],
        },
      },
    });
    chatMessages = [
      {
        role: "user",
        content:
          "Summarize the following chat: " +
          formatMessagesForSummary(previousChat?.messages ?? []),
      } satisfies ModelMessage,
    ];
  }

  return chatMessages;
}
