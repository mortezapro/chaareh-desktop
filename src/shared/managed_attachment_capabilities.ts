export const MANAGED_PROVIDER_ID = "chareh-managed";
const textExtensions = new Set([
  "txt",
  "md",
  "mdx",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "less",
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "cs",
  "sql",
  "sh",
  "ps1",
  "toml",
  "ini",
  "conf",
  "log",
  "svg",
  "graphql",
  "prisma",
  "vue",
  "svelte",
]);
export type AttachmentCapabilityInput = {
  name: string;
  type: string;
  attachmentType: "chat-context" | "upload-to-codebase";
};
export function managedAttachmentCapability(
  file: AttachmentCapabilityInput,
): "text" | "asset" | "unsupported" {
  if (file.attachmentType === "upload-to-codebase") return "asset";
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  // MIME alone is insufficient: image/svg+xml is textual, while a mislabeled
  // PDF or image must never be advertised as readable project context.
  if (extension && textExtensions.has(extension)) return "text";
  return "unsupported";
}
export function unsupportedManagedAttachments(
  files: AttachmentCapabilityInput[],
) {
  return files
    .filter((file) => managedAttachmentCapability(file) === "unsupported")
    .map((file) => file.name);
}
export const MANAGED_ATTACHMENT_MESSAGE =
  "هوش مصنوعی چاره can read text and source files. Images, PDF, Office documents, audio and video cannot be read in this chat. Convert references to text, choose a compatible model, or attach files as project assets (their contents will not be interpreted).";
