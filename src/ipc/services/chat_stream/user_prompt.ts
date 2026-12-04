import {
  formatDomSelection,
  sourceSelections,
} from "@/shared/dom_selection_context";

import { db } from "@/db";

import { getcharehAppPath } from "@/paths/paths";
import { buildcharehMediaUrl } from "@/lib/charehMediaUrl";

import { charehError, charehErrorKind } from "@/errors/chareh_error";

import log from "electron-log";
import { sendTelemetryEvent } from "@/ipc/utils/telemetry";

import fs from "node:fs";
import * as path from "path";
import * as crypto from "crypto";
import { readFile, writeFile } from "fs/promises";

import { escapeXmlAttr } from "../../../../shared/xmlEscape";

import {
  parseMediaMentions,
  stripResolvedMediaMentions,
} from "@/shared/parse_media_mentions";
import { prompts as promptsTable } from "@/db/schema";
import { inArray } from "drizzle-orm";
import { replacePromptReference } from "@/ipc/utils/replacePromptReference";
import { replaceSlashSkillReference } from "@/ipc/utils/replaceSlashSkillReference";
import { resolveMediaMentions } from "@/ipc/utils/resolve_media_mentions";
import { parsePlanFile, validatePlanId } from "@/ipc/handlers/planUtils";
import { ensurecharehGitignored } from "@/ipc/handlers/gitignoreUtils";
import {
  appendAttachmentManifestEntriesWithLogicalNames,
  createUniqueAttachmentLogicalName,
  chareh_MEDIA_DIR_NAME,
  type AttachmentManifestEntryInput,
} from "@/ipc/utils/media_path_utils";

import {
  isTextFile,
  type PendingStoredChatAttachment,
  type StoredChatAttachment,
} from "@/ipc/utils/chat_attachment_utils";
import { inspectBase64DataUrl } from "@/shared/chatAttachmentLimits";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function prepareStreamUserPrompt(
  bindings: Pick<ChatStreamBindings, "chat" | "req" | "state">,
) {
  const { chat, req, state } = bindings;
  // Process attachments if any
  let attachmentInfo = "";
  // Display-only attachment info uses <chareh-attachment> tags for inline rendering
  let displayAttachmentInfo = "";
  let storedAttachments: StoredChatAttachment[] = [];
  const pendingStoredAttachments: PendingStoredChatAttachment[] = [];
  const manifestEntries: AttachmentManifestEntryInput[] = [];
  const usedLogicalNames = new Set<string>();
  const appPath = getcharehAppPath(chat.app.path);

  // Detach the serialized payloads from the long-lived stream request as
  // soon as they are persisted. Otherwise every base64 string remains
  // reachable for the entire LLM turn and duplicates later disk reads.
  let incomingAttachments = req.attachments;
  req.attachments = undefined;
  if (incomingAttachments && incomingAttachments.length > 0) {
    attachmentInfo = "\n\nAttachments:\n";

    // Create persistent .chareh/media directory for this app
    const mediaDir = path.join(appPath, chareh_MEDIA_DIR_NAME);
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    await ensurecharehGitignored(appPath);

    for (const attachment of incomingAttachments) {
      const inspection = inspectBase64DataUrl(attachment.data);
      if (!inspection.ok) {
        throw new charehError(
          `"${attachment.name}" is not a valid base64 attachment.`,
          charehErrorKind.Validation,
        );
      }
      const base64Data = attachment.data.slice(inspection.payloadStart);
      const fileBuffer = Buffer.from(base64Data, "base64");
      const hash = crypto.createHash("sha256").update(fileBuffer).digest("hex");
      const fileExtension = path.extname(attachment.name);
      const filename = `${hash}${fileExtension}`;
      const logicalName = createUniqueAttachmentLogicalName(
        attachment.name,
        usedLogicalNames,
      );

      // Save to .chareh/media dir
      const persistentPath = path.join(mediaDir, filename);
      await writeFile(persistentPath, fileBuffer);
      state.attachmentPaths.push(persistentPath);
      pendingStoredAttachments.push({
        filePath: persistentPath,
        attachmentType: attachment.attachmentType,
      });
      manifestEntries.push({
        requestedLogicalName: logicalName,
        originalName: attachment.name,
        storedFileName: filename,
        mimeType: attachment.type,
        sizeBytes: fileBuffer.byteLength,
        createdAt: new Date().toISOString(),
      });
      sendTelemetryEvent("attachment.stored", {
        appId: chat.app.id,
        chatId: req.chatId,
        attachmentType: attachment.attachmentType,
        mimeType: attachment.type,
        sizeBytes: fileBuffer.byteLength,
      });

      // Build chareh-media:// URL for display
      // Use a fixed hostname to avoid URL hostname normalization (lowercasing)
      // Encode path segments so special characters (spaces, #, ?, %) don't
      // break URL parsing. The protocol handler already decodeURIComponent's.
      const mediaUrl = `chareh-media://media/${encodeURIComponent(chat.app.path)}/.chareh/media/${encodeURIComponent(filename)}`;

      // Build display tag for inline rendering (escape attribute values)
      displayAttachmentInfo += `\n<chareh-attachment name="${escapeXmlAttr(attachment.name)}" type="${escapeXmlAttr(attachment.type)}" url="${escapeXmlAttr(mediaUrl)}" path="${escapeXmlAttr(persistentPath)}" attachment-type="${escapeXmlAttr(attachment.attachmentType)}"></chareh-attachment>\n`;

      if (attachment.attachmentType === "upload-to-codebase") {
        // Provide the .chareh/media path so the AI can copy it into the codebase
        attachmentInfo += `\n\nFile to upload to codebase: "${attachment.name}" (path: ${persistentPath})\nUse the copy_file tool when tools are available, or emit a <chareh-copy> tag otherwise, to copy this file into the codebase at the appropriate location.\n`;
      } else {
        // For chat-context, provide file info for reference (no path to avoid auto-copying)
        attachmentInfo += `- ${attachment.name} (${attachment.type})\n`;
        // If it's a text-based file, try to include the content
        if (await isTextFile(persistentPath)) {
          try {
            attachmentInfo += `<chareh-text-attachment filename="${escapeXmlAttr(attachment.name)}" type="${escapeXmlAttr(attachment.type)}" path="${escapeXmlAttr(persistentPath)}">
                </chareh-text-attachment>
                \n\n`;
          } catch (err) {
            logger.error(`Error reading file content: ${err}`);
          }
        }
      }
    }
  }
  incomingAttachments = undefined;

  // Build the full AI prompt. Attachment-specific instructions are added
  // to the user message, never the system prompt.
  let userPrompt = req.prompt;
  // Build the display prompt (with <chareh-attachment> tags for inline rendering)
  // This separates what the user sees from what the AI receives.
  let displayUserPrompt: string | undefined;
  if (displayAttachmentInfo) {
    displayUserPrompt = req.prompt + displayAttachmentInfo;
  }
  // Inline referenced prompt contents for mentions like @prompt:<id>
  try {
    const matches = Array.from(userPrompt.matchAll(/@prompt:(\d+)/g));
    if (matches.length > 0) {
      const ids = Array.from(new Set(matches.map((m) => Number(m[1]))));
      const referenced = await db
        .select()
        .from(promptsTable)
        .where(inArray(promptsTable.id, ids));
      if (referenced.length > 0) {
        const promptsMap: Record<number, string> = {};
        for (const p of referenced) {
          promptsMap[p.id] = p.content;
        }
        userPrompt = replacePromptReference(userPrompt, promptsMap);
      }
    }
  } catch (e) {
    logger.error("Failed to inline referenced prompts:", e);
  }

  // Expand /slug skill references (e.g. /webapp-testing) to prompt content
  try {
    const slashSkillPattern = /(?:^|\s)\/([a-zA-Z0-9-]+)(?=\s|$)/;
    if (slashSkillPattern.test(userPrompt)) {
      const allPrompts = db.select().from(promptsTable).all();
      const promptsBySlug: Record<string, string> = {};
      for (const p of allPrompts) {
        if (p.slug && !promptsBySlug[p.slug]) {
          promptsBySlug[p.slug] = p.content;
        }
      }
      userPrompt = replaceSlashSkillReference(userPrompt, promptsBySlug);
    }
  } catch (e) {
    logger.error("Failed to expand slash skill references:", e);
  }

  // Resolve @media: mentions to image attachments
  const mediaRefs = parseMediaMentions(userPrompt);
  if (mediaRefs.length > 0) {
    try {
      const resolvedMedia = await resolveMediaMentions(
        mediaRefs,
        chat.app.path,
        chat.app.name,
      );
      const resolvedMediaRefs = resolvedMedia.map((media) =>
        encodeURIComponent(media.fileName),
      );
      let mediaDisplayInfo = "";
      for (const media of resolvedMedia) {
        state.attachmentPaths.push(media.filePath);
        const logicalName = createUniqueAttachmentLogicalName(
          media.fileName,
          usedLogicalNames,
        );
        const stat = await fs.promises.stat(media.filePath);
        pendingStoredAttachments.push({
          filePath: media.filePath,
          attachmentType: "chat-context",
        });
        manifestEntries.push({
          requestedLogicalName: logicalName,
          originalName: media.fileName,
          storedFileName: media.fileName,
          mimeType: media.mimeType,
          sizeBytes: stat.size,
          createdAt: new Date().toISOString(),
        });
        const mediaUrl = buildcharehMediaUrl(chat.app.path, media.fileName);
        mediaDisplayInfo += `\n<chareh-attachment name="${escapeXmlAttr(media.fileName)}" type="${escapeXmlAttr(media.mimeType)}" url="${escapeXmlAttr(mediaUrl)}" path="${escapeXmlAttr(media.filePath)}" attachment-type="chat-context"></chareh-attachment>\n`;
      }
      // Strip only resolved @media: tags from the prompt text.
      // This preserves adjacent user text when mentions are directly followed
      // by text without a whitespace separator.
      userPrompt = stripResolvedMediaMentions(userPrompt, resolvedMediaRefs);
      // Build display prompt with attachment tags for inline rendering.
      if (mediaDisplayInfo) {
        const strippedPrompt = stripResolvedMediaMentions(
          displayUserPrompt ?? req.prompt,
          resolvedMediaRefs,
        );
        displayUserPrompt = strippedPrompt + mediaDisplayInfo;
      }
    } catch (e) {
      logger.error("Failed to resolve media mentions:", e);
    }
  }

  const finalizedManifestEntries =
    await appendAttachmentManifestEntriesWithLogicalNames(
      appPath,
      manifestEntries,
    );
  storedAttachments = finalizedManifestEntries.map((entry, index) => ({
    ...entry,
    filePath: pendingStoredAttachments[index].filePath,
    attachmentType: pendingStoredAttachments[index].attachmentType,
  }));

  // Expand /implement-plan= into full implementation prompt
  // Keep the original short form for display in the UI; the expanded
  // content is only injected into the AI message history.
  let implementPlanDisplayPrompt: string | undefined;
  const implementPlanMatch = userPrompt.match(/^\/implement-plan=(.+)$/);
  if (implementPlanMatch) {
    try {
      implementPlanDisplayPrompt = userPrompt;
      const planSlug = implementPlanMatch[1];
      validatePlanId(planSlug);
      const appPath = getcharehAppPath(chat.app.path);
      const planFilePath = path.join(
        appPath,
        ".chareh",
        "plans",
        `${planSlug}.md`,
      );
      const raw = await fs.promises.readFile(planFilePath, "utf-8");
      const { meta, content } = parsePlanFile(raw);

      const planPath = `.chareh/plans/${planSlug}.md`;

      userPrompt = `Please implement the following plan:

## ${meta.title || "Implementation Plan"}

${content}

Start implementing this plan now. Follow the steps outlined and create/modify the necessary files.
You may update the plan at \`${planPath}\` to mark your progress.`;
    } catch (e) {
      implementPlanDisplayPrompt = undefined;
      logger.error("Failed to expand /implement-plan= prompt:", e);
    }
  }

  const componentsToProcess = req.selectedComponents || [];
  const selectedSourceComponents = sourceSelections(componentsToProcess);

  if (componentsToProcess.length > 0) {
    userPrompt += "\n\nSelected components:\n";

    for (const component of componentsToProcess) {
      if (component.kind === "dom") {
        userPrompt += formatDomSelection(component);
        continue;
      }
      let componentSnippet = "[component snippet not available]";
      try {
        const componentFileContent = await readFile(
          path.join(getcharehAppPath(chat.app.path), component.relativePath),
          "utf8",
        );
        const lines = componentFileContent.split(/\r?\n/);
        const selectedIndex = component.lineNumber - 1;

        // Let's get one line before and three after for context.
        const startIndex = Math.max(0, selectedIndex - 1);
        const endIndex = Math.min(lines.length, selectedIndex + 4);

        const snippetLines = lines.slice(startIndex, endIndex);
        const selectedLineInSnippetIndex = selectedIndex - startIndex;

        if (snippetLines[selectedLineInSnippetIndex]) {
          snippetLines[selectedLineInSnippetIndex] =
            `${snippetLines[selectedLineInSnippetIndex]} // <-- EDIT HERE`;
        }

        componentSnippet = snippetLines.join("\n");
      } catch (err) {
        logger.error(`Error reading selected component file content: ${err}`);
      }

      userPrompt += `\n${componentsToProcess.length > 1 ? `${componentsToProcess.indexOf(component) + 1}. ` : ""}Component: ${component.name} (file: ${component.relativePath})

Snippet:
\`\`\`
${componentSnippet}
\`\`\`
`;
    }
  }

  const defaultAiUserPrompt =
    userPrompt + (attachmentInfo ? attachmentInfo : "");

  return {
    storedAttachments,
    appPath,
    userPrompt,
    displayUserPrompt,
    implementPlanDisplayPrompt,
    selectedSourceComponents,
    defaultAiUserPrompt,
  };
}
