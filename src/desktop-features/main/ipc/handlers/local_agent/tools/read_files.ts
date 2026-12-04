import { z } from "zod";
import { readFileSchema, readFileTool } from "./read_file";
import { escapeXmlAttr, type ToolDefinition } from "./types";
import { AGENT_READ_FILE_TRUNCATION_NOTICE } from "@/ipc/utils/bounded_text_file";

const schema = z.object({ files: z.array(readFileSchema).min(1).max(6) });
type FileRead = z.infer<typeof readFileSchema>;

function groupFileReads(files: FileRead[]) {
  const groups: { indices: number[]; file: FileRead }[] = [];
  const ordered = files
    .map((file, index) => ({ file, index }))
    .sort(
      (a, b) =>
        (a.file.start_line_one_indexed ?? 1) -
        (b.file.start_line_one_indexed ?? 1),
    );
  for (const { file, index } of ordered) {
    const end = file.end_line_one_indexed_inclusive;
    const group =
      end === undefined
        ? undefined
        : groups.find(
            ({ file: range }) =>
              range.path === file.path &&
              range.app_name === file.app_name &&
              range.end_line_one_indexed_inclusive !== undefined &&
              (file.start_line_one_indexed ?? 1) <=
                range.end_line_one_indexed_inclusive,
          );
    if (group && end !== undefined) {
      group.indices.push(index);
      group.file.end_line_one_indexed_inclusive = Math.max(
        end,
        group.file.end_line_one_indexed_inclusive!,
      );
    } else {
      groups.push({ indices: [index], file: { ...file } });
    }
  }
  for (const group of groups) group.indices.sort((a, b) => a - b);
  return groups.sort((a, b) => a.indices[0] - b.indices[0]);
}

export const readFilesTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "read_files",
  description:
    "Read 1–6 already identified independent file ranges in one model step. Each entry uses read_file arguments, defaults, redaction and access checks. Explicit overlapping ranges for the same file and app may share one result with original line coordinates. Open-ended reads retain their own paging. Search first if paths/ranges are unknown; do not batch a read that depends on another result.",
  inputSchema: schema,
  defaultConsent: "always",
  buildXml: (args) =>
    `<chareh-status title="${escapeXmlAttr("در حال خواندن فایل‌ها")}" state="running">${args.files?.length ?? 0}</chareh-status>`,
  execute: async ({ files }, ctx) => {
    // Bounded concurrency and an all-settled barrier keep cancellation/ownership
    // alive until every admitted read finishes. Never run dependent mutations.
    const results: { index: number; text: string }[] = [];
    const groups = groupFileReads(files);
    const read = async (file: FileRead) => {
      ctx.abortSignal?.throwIfAborted();
      try {
        return {
          content: await readFileTool.execute(file, ctx),
          failed: false,
        };
      } catch (error) {
        return {
          content: `Error: ${error instanceof Error ? error.message : "File could not be read"}`,
          failed: true,
        };
      }
    };
    const append = (indices: number[], file: FileRead, content: string) => {
      const label = JSON.stringify({
        path: file.path,
        app_name: file.app_name,
        start_line_one_indexed: file.start_line_one_indexed ?? 1,
        end_line_one_indexed_inclusive: file.end_line_one_indexed_inclusive,
      });
      results.push({
        index: indices[0],
        text: `File ${indices.map((index) => index + 1).join(", ")} ${label}\n${content}`,
      });
    };
    for (let start = 0; start < groups.length; start += 3) {
      ctx.abortSignal?.throwIfAborted();
      const group = groups.slice(start, start + 3);
      const settled = await Promise.allSettled(
        group.map(async ({ file, indices }) => {
          const result = await read(file);
          if (
            indices.length > 1 &&
            (result.failed ||
              result.content.endsWith(AGENT_READ_FILE_TRUNCATION_NOTICE))
          ) {
            for (const index of indices) {
              const original = await read(files[index]);
              append([index], files[index], original.content);
            }
          } else {
            append(indices, file, result.content);
          }
        }),
      );
      for (const result of settled) {
        if (result.status === "rejected") throw result.reason;
      }
    }
    ctx.abortSignal?.throwIfAborted();
    ctx.onXmlComplete(
      `<chareh-status title="خواندن فایل‌ها پایان یافت" state="finished"></chareh-status>`,
    );
    return results
      .sort((a, b) => a.index - b.index)
      .map(({ text }) => text)
      .join("\n\n---\n\n");
  },
};
