import type { ChatAnnotation } from "@/atoms/chatAnnotationAtoms";
import type { FileAttachment } from "@/ipc/types";
import { composeChatPrompt } from "@/lib/serializeChatAnnotations";
import { MAX_CHAT_PROMPT_CHARS } from "@/shared/chatAttachmentLimits";
import {
  MANAGED_PROVIDER_ID,
  unsupportedManagedAttachments,
} from "@/shared/managed_attachment_capabilities";

export function buildChatComposerPrompt(
  inputValue: string,
  imageJobs: readonly { result?: { fileName: string } }[],
  annotations: ChatAnnotation[],
): string {
  const imageMentions = imageJobs
    .map((job) => `@media:${encodeURIComponent(job.result!.fileName)}`)
    .join(" ");
  const promptWithImages = inputValue.trim()
    ? imageMentions
      ? `${inputValue} ${imageMentions}`
      : inputValue
    : imageMentions;
  return composeChatPrompt(promptWithImages, annotations);
}

export function validateChatComposerPayload(
  prompt: string,
  provider: string | undefined,
  attachments: FileAttachment[],
): "prompt-too-long" | "unsupported-managed-attachments" | null {
  if (prompt.length > MAX_CHAT_PROMPT_CHARS) return "prompt-too-long";
  if (
    provider === MANAGED_PROVIDER_ID &&
    (unsupportedManagedAttachments(
      attachments.map(({ file, type }) => ({
        name: file.name,
        type: file.type,
        attachmentType: type,
      })),
    ).length ||
      /@media:/.test(prompt))
  )
    return "unsupported-managed-attachments";
  return null;
}
