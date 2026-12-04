import { z } from "zod";
import type { ToolDefinition } from "./types";
import { escapeXmlContent } from "./types";

const schema = z.object({
  result_id: z.string().regex(/^result_[a-f0-9]{24}$/),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(256).max(8000).optional(),
  find_text: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe(
      "Optional literal text to locate in this saved output; returns a surrounding window without fetching the whole log.",
    ),
});

export const readToolOutputTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "read_tool_output",
  description:
    "Read exact saved tool output omitted from a model-facing summary. Use the result_id from that summary and follow next_offset to page through it. This does not rerun checks or read the current file. Snapshots are scoped to this actor/turn and bounded; if unavailable, inspect source or existing test artifacts, never repeat a mutation just to recover logs.",
  inputSchema: schema,
  defaultConsent: "always",
  execute: async (args, ctx) => {
    if (!ctx.toolEvidence)
      throw new Error("No tool output snapshots are available in this actor.");
    const result = ctx.toolEvidence.read(
      args.result_id,
      args.offset,
      args.limit,
      args.find_text,
    );
    ctx.onXmlComplete(
      `<chareh-status title="جزئیات خروجی ابزار" state="finished">${escapeXmlContent(result)}</chareh-status>`,
    );
    return result;
  },
};
