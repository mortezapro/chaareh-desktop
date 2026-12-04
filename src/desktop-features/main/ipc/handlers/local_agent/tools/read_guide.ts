import { z } from "zod";
import { ToolDefinition, escapeXmlAttr } from "./types";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

import addAuthentication from "@/prompts/guides/add-authentication.md?raw";
import addEmailVerification from "@/prompts/guides/add-email-verification.md?raw";
import addPasswordReset from "@/prompts/guides/add-password-reset.md?raw";
import { filterGuideByFramework } from "@/prompts/guides/filter_guide_by_framework";
import {
  fileEditingGuide,
  imageGenerationGuide,
  subagentGuide,
} from "@/prompts/local_agent_prompt";

/**
 * Registry of available guides. To add a new guide, import its .md file
 * with ?raw and add an entry here.
 */
const GUIDES: Record<string, string> = {
  "add-authentication": addAuthentication,
  "add-email-verification": addEmailVerification,
  "add-password-reset": addPasswordReset,
};

const SPECIALIZED_GUIDES = [
  {
    id: "file-editing",
    description: "Choose and apply safe file edits",
    tools: ["search_replace", "write_file"],
    content: fileEditingGuide,
  },
  {
    id: "validation",
    description: "Diagnose and verify a production build",
    tools: ["run_build"],
    content: () =>
      "Run the build after dependent edits finish. Diagnose the first actionable error, fix the cause, and repeat the affected check. Report only checks you ran.",
  },
  {
    id: "app-lifecycle",
    description: "Diagnose and restart the app preview",
    tools: ["restart_app"],
    content: () =>
      "Rely on hot reload for ordinary edits. Restart only when requested, when the preview is unresponsive, or after a process-boundary change. Inspect logs before retrying.",
  },
  {
    id: "database-provider",
    description: "Inspect schema and preserve credential boundaries",
    tools: ["get_database_table_schema"],
    content: () =>
      "Inspect the connected database schema before assuming table or column names. Respect the configured provider, tool consent, and existing server-side credential boundaries.",
  },
  {
    id: "images",
    description: "Generate and reference visual assets",
    tools: ["generate_image", "copy_file"],
    content: imageGenerationGuide,
  },
  {
    id: "subagents",
    description: "Assign bounded work and validate the result",
    tools: ["spawn_agent"],
    content: subagentGuide,
  },
] as const;

export function specializedGuideCatalog(available: ReadonlySet<string>) {
  return SPECIALIZED_GUIDES.filter((guide) =>
    guide.tools.every((name) => available.has(name)),
  ).map((guide) => ({ ...guide, version: 1 }));
}

export function specializedGuideContent(
  id: string,
  available: ReadonlySet<string>,
) {
  return specializedGuideCatalog(available)
    .find((guide) => guide.id === id)
    ?.content();
}

const readGuideSchema = z.object({
  guide: z
    .string()
    .describe(
      "Name of the guide to read (e.g. 'add-authentication', 'add-email-verification', 'add-password-reset')",
    ),
});

export const readGuideTool: ToolDefinition<z.infer<typeof readGuideSchema>> = {
  name: "read_guide",
  description:
    "Read a detailed instruction guide. Use this when the system prompt tells you to load a guide before implementing a feature.",
  inputSchema: readGuideSchema,
  defaultConsent: "always",

  getConsentPreview: (args) => `Read guide: ${args.guide}`,

  buildXml: (args) => {
    if (!args.guide) return undefined;
    return `<chareh-read-guide name="${escapeXmlAttr(args.guide)}"></chareh-read-guide>`;
  },

  execute: async (args, ctx) => {
    if (Object.hasOwn(GUIDES, args.guide)) {
      return filterGuideByFramework(GUIDES[args.guide], ctx.frameworkType);
    }
    const content = ctx.resolveSpecializedGuide?.(args.guide);
    if (!content) {
      const available = Object.keys(GUIDES).join(", ");
      throw new charehError(
        `Guide "${args.guide}" not found. Available guides: ${available}`,
        charehErrorKind.NotFound,
      );
    }
    return content;
  },
};
