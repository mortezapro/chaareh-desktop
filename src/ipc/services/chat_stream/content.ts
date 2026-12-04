import { ModelMessage, TextPart, ImagePart } from "ai";

import log from "electron-log";

import * as path from "path";

import { readFile } from "fs/promises";

import { escapeXmlAttr } from "../../../../shared/xmlEscape";

import {
  getInlineImageMimeType,
  isTextFile,
} from "@/ipc/utils/chat_attachment_utils";

const logger = log.scope("chat_stream_handlers");
// Helper function to replace text attachment placeholders with full content
export async function replaceTextAttachmentWithContent(
  text: string,
  filePath: string,
  fileName: string,
): Promise<string> {
  try {
    if (await isTextFile(filePath)) {
      // Read the full content
      const fullContent = await readFile(filePath, "utf-8");

      // Replace the placeholder tag with the full content.
      // The path attribute in the tag is XML-escaped (via escapeXmlAttr), so we
      // must also XML-escape the path before regex-escaping to ensure a match.
      const xmlEscapedPath = escapeXmlAttr(filePath);
      const escapedPath = xmlEscapedPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const tagPattern = new RegExp(
        `<chareh-text-attachment filename="[^"]*" type="[^"]*" path="${escapedPath}">\\s*<\\/chareh-text-attachment>`,
        "g",
      );

      const replacedText = text.replace(
        tagPattern,
        `Full content of ${fileName}:\n\`\`\`\n${fullContent}\n\`\`\``,
      );

      logger.log(
        `Replaced text attachment content for: ${fileName} - length before: ${text.length} - length after: ${replacedText.length}`,
      );
      return replacedText;
    }
    return text;
  } catch (error) {
    logger.error(`Error processing text file: ${error}`);
    return text;
  }
}

// Helper function to convert traditional message to one with proper image attachments
export async function prepareMessageWithAttachments(
  message: ModelMessage,
  attachmentPaths: string[],
  {
    includeImageAttachments = true,
    inlineTextAttachments = true,
  }: {
    includeImageAttachments?: boolean;
    inlineTextAttachments?: boolean;
  } = {},
): Promise<ModelMessage> {
  let textContent = message.content;
  // Get the original text content
  if (typeof textContent !== "string") {
    logger.warn(
      "Message content is not a string - shouldn't happen but using message as-is",
    );
    return message;
  }

  if (inlineTextAttachments) {
    // Process text file attachments - replace placeholder tags with full content
    for (const filePath of attachmentPaths) {
      const fileName = path.basename(filePath);
      textContent = await replaceTextAttachmentWithContent(
        textContent,
        filePath,
        fileName,
      );
    }
  }

  // For user messages with attachments, create a content array
  const contentParts: (TextPart | ImagePart)[] = [];

  // Add the text part first with possibly modified content
  contentParts.push({
    type: "text",
    text: textContent,
  });

  if (includeImageAttachments) {
    // Add image parts for any image attachments
    for (const filePath of attachmentPaths) {
      const mimeType = getInlineImageMimeType(filePath);
      if (mimeType) {
        try {
          // Read the file as a buffer and convert to base64 string
          // Using base64 strings instead of raw Buffers ensures proper JSON serialization
          // for storage in aiMessagesJson (raw Buffers serialize inefficiently and exceed size limits)
          const imageBuffer = await readFile(filePath);
          const base64Data = imageBuffer.toString("base64");

          // Add the image to the content parts with base64 data and mediaType
          contentParts.push({
            type: "image",
            image: base64Data,
            mediaType: mimeType,
          });

          logger.log(`Added image attachment: ${filePath}`);
        } catch (error) {
          logger.error(`Error reading image file: ${error}`);
        }
      }
    }
  }

  // Return the message with the content array
  return {
    role: "user",
    content: contentParts,
  };
}

export function removeNonEssentialTags(text: string): string {
  return removeProblemReportTags(removeThinkingTags(text));
}

export function removeThinkingTags(text: string): string {
  const thinkRegex = /<think>([\s\S]*?)<\/think>/g;
  return text.replace(thinkRegex, "").trim();
}

export function removeProblemReportTags(text: string): string {
  const problemReportRegex =
    /<chareh-problem-report[^>]*>[\s\S]*?<\/chareh-problem-report>/g;
  return text.replace(problemReportRegex, "").trim();
}

export function removecharehTags(text: string): string {
  const charehRegex = /<chareh-[^>]*>[\s\S]*?<\/chareh-[^>]*>/g;
  return text.replace(charehRegex, "").trim();
}

export function hasUnclosedcharehWrite(text: string): boolean {
  // Find the last opening chareh-write tag
  const openRegex = /<chareh-write[^>]*>/g;
  let lastOpenIndex = -1;
  let match;

  while ((match = openRegex.exec(text)) !== null) {
    lastOpenIndex = match.index;
  }

  // If no opening tag found, there's nothing unclosed
  if (lastOpenIndex === -1) {
    return false;
  }

  // Look for a closing tag after the last opening tag
  const textAfterLastOpen = text.substring(lastOpenIndex);
  const hasClosingTag = /<\/chareh-write>/.test(textAfterLastOpen);

  return !hasClosingTag;
}

export function escapecharehTags(text: string): string {
  // Escape چاره tags in reasoning content
  // We are replacing the opening tag with a look-alike character
  // to avoid issues where thinking content includes چاره tags
  // and are mishandled by:
  // 1. FE markdown parser
  // 2. Main process response processor
  return text.replace(/<chareh/g, "＜چاره").replace(/<\/chareh/g, "＜/chareh");
}

export function createCodebasePrompt(codebaseInfo: string): string {
  return `${CODEBASE_PROMPT_PREFIX} ${codebaseInfo}`;
}

export function createOtherAppsCodebasePrompt(
  otherAppsCodebaseInfo: string,
): string {
  return `
# Referenced Apps

These are the other apps that I've mentioned in my prompt. These other apps' codebases are READ-ONLY.

${otherAppsCodebaseInfo}
`;
}

export function formatMessagesForSummary(
  messages: { role: string; content: string | undefined }[],
) {
  if (messages.length <= 8) {
    // If we have 8 or fewer messages, include all of them
    return messages
      .map((m) => `<message role="${m.role}">${m.content}</message>`)
      .join("\n");
  }

  // Take first 2 messages and last 6 messages
  const firstMessages = messages.slice(0, 2);
  const lastMessages = messages.slice(-6);

  // Combine them with an indicator of skipped messages
  const combinedMessages = [
    ...firstMessages,
    {
      role: "system",
      content: `[... ${messages.length - 8} messages omitted ...]`,
    },
    ...lastMessages,
  ];

  return combinedMessages
    .map((m) => `<message role="${m.role}">${m.content}</message>`)
    .join("\n");
}
const CODEBASE_PROMPT_PREFIX = "This is my codebase.";
