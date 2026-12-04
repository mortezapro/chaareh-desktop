import { createHash, randomUUID } from "node:crypto";
import type { ModelMessage, ToolSet } from "ai";

const PROJECTED_TOOLS = new Set([
  "read_file",
  "read_files",
  "read_logs",
  "run_build",
  "run_tests",
  "run_type_checks",
]);
const DEDUPLICATED_TOOLS = new Set([
  "read_file",
  "read_files",
  "list_files",
  "grep",
]);
const MAX_ENTRY_BYTES = 512 * 1024;
const MAX_STORE_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 64;
const toolsToStores = new WeakMap<object, ToolEvidenceStore>();
export interface ToolEvidenceStats {
  originalChars: number;
  modelChars: number;
  summarizedResults: number;
  duplicateExcerpts: number;
}

function textOutput(output: unknown): string | undefined {
  if (!output || typeof output !== "object") return;
  const value = output as { type?: string; value?: unknown };
  if (value.type === "text" && typeof value.value === "string")
    return value.value;
  if (value.type === "json") return textOutput(value.value);
}

// Repetition is exact, not a heuristic that might merge distinct diagnostics.
function collapseRepeatedLines(lines: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < lines.length;) {
    let next = i + 1;
    while (next < lines.length && lines[next] === lines[i]) next++;
    result.push(lines[i]);
    if (next - i > 1)
      result.push(`[Previous line repeated ${next - i} times in total]`);
    i = next;
  }
  return result;
}

function prefix(text: string, end: number) {
  if (/[\uD800-\uDBFF]/.test(text[end - 1] ?? "")) end--;
  return text.slice(0, end);
}
function suffix(text: string, count: number) {
  let start = Math.max(0, text.length - count);
  if (/[\uDC00-\uDFFF]/.test(text[start] ?? "")) start++;
  return text.slice(start);
}

export function summarizeToolText(tool: string, text: string): string {
  const limit = tool === "read_file" ? 12000 : 6000;
  if (text.length <= limit) return text;
  const lines = text.split("\n");
  const selected = new Set<number>();
  for (let i = 0; i < Math.min(12, lines.length); i++) selected.add(i);
  for (let i = Math.max(0, lines.length - 12); i < lines.length; i++)
    selected.add(i);
  if (tool !== "read_file") {
    for (let i = 0; i < lines.length; i++) {
      if (
        /error|warn|fail|exception|assert|expected|received|cannot|timeout|cancel|incomplete|unavailable|not attempted|artifacts?|snapshot|screenshot|next:|attempt|remaining|\.\w+[:(]\d|خطا|هشدار|ناموفق/i.test(
          lines[i],
        )
      ) {
        for (
          let j = Math.max(0, i - 1);
          j <= Math.min(lines.length - 1, i + 2);
          j++
        )
          selected.add(j);
      }
    }
  }
  const chunks: string[] = [];
  let previous = -1;
  for (const i of [...selected].sort((a, b) => a - b)) {
    if (i > previous + 1) chunks.push(`[${i - previous - 1} lines omitted]`);
    chunks.push(lines[i]);
    previous = i;
  }
  const compact = collapseRepeatedLines(chunks).join("\n");
  if (compact.length <= limit) return compact;
  // Retain both outcome/header and closing instructions/artifact references.
  const head = Math.floor(limit * 0.7);
  return `${prefix(compact, head)}\n[More output omitted; retrieve snapshot for exact details]\n${suffix(compact, limit - head)}`;
}

function stableInput(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return JSON.stringify(input) ?? "";
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(input).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}

export class ToolEvidenceStore {
  stats: ToolEvidenceStats = {
    originalChars: 0,
    modelChars: 0,
    summarizedResults: 0,
    duplicateExcerpts: 0,
  };
  private readonly scope = randomUUID();
  private readonly entries = new Map<string, { text: string; bytes: number }>();
  private bytes = 0;
  private readonly ranges = new Map<
    string,
    { startLine: number; version: string; digest: string }
  >();

  recordFileRange(
    callId: string,
    range: { startLine: number; version: string },
    text: string,
  ) {
    if (this.ranges.size >= MAX_ENTRIES && !this.ranges.has(callId)) return;
    this.ranges.set(callId, {
      startLine: range.startLine,
      version: range.version,
      digest: createHash("sha256").update(text).digest("hex"),
    });
  }

  constructor(
    private readonly maxBytes = MAX_STORE_BYTES,
    private readonly maxEntries = MAX_ENTRIES,
  ) {}

  private remember(
    callId: string,
    text: string,
    pinned: Set<string>,
  ): string | undefined {
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > MAX_ENTRY_BYTES || bytes > this.maxBytes) return;
    const id =
      "result_" +
      createHash("sha256")
        .update(this.scope)
        .update(callId)
        .update(text)
        .digest("hex")
        .slice(0, 24);
    const previous = this.entries.get(id);
    if (previous) {
      this.entries.delete(id);
      this.bytes -= previous.bytes;
    }
    this.entries.set(id, { text, bytes });
    this.bytes += bytes;
    while (this.bytes > this.maxBytes || this.entries.size > this.maxEntries) {
      const oldest = [...this.entries.keys()].find(
        (key) => key !== id && !pinned.has(key),
      );
      if (!oldest) {
        this.entries.delete(id);
        this.bytes -= bytes;
        return;
      }
      this.bytes -= this.entries.get(oldest)!.bytes;
      this.entries.delete(oldest);
    }
    return id;
  }

  read(id: string, offset = 0, limit = 4000, findText?: string): string {
    const entry = this.entries.get(id);
    if (!entry)
      throw new Error(
        "Output snapshot is unavailable in this actor/turn (expired, evicted or restarted). Reread the source with its read-only tool or inspect existing test artifacts. Do not rerun a mutation merely to recover its output.",
      );
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > entry.text.length ||
      !Number.isInteger(limit) ||
      limit < 256 ||
      limit > 8000
    )
      throw new Error("Invalid output snapshot range.");
    let start = offset;
    if (findText != null) {
      if (!findText.length || findText.length > 256)
        throw new Error("Invalid literal search text.");
      const match = entry.text.indexOf(findText, offset);
      if (match < 0)
        return `[Saved tool output ${id}: literal text not found at or after offset ${offset}. This is only a search of this historical snapshot.]`;
      start = Math.max(offset, match - Math.floor(limit / 4));
    }
    if (start > 0 && /[\uDC00-\uDFFF]/.test(entry.text[start] ?? "")) start--;
    let end = Math.min(entry.text.length, start + limit);
    if (
      end < entry.text.length &&
      /[\uD800-\uDBFF]/.test(entry.text[end - 1] ?? "")
    )
      end--;
    return `[Saved tool output ${id}; offsets ${start}-${end} of ${entry.text.length}; ${end < entry.text.length ? `next_offset=${end}` : "end of snapshot"}. This is historical output, not a fresh check.]\n${entry.text.slice(start, end)}`;
  }

  project(messages: ModelMessage[]): ModelMessage[] {
    const calls = new Map<string, { name: string; input: unknown }>();
    const candidates: {
      message: number;
      part: number;
      callId: string;
      tool: string;
      text: string;
      key?: string;
    }[] = [];
    messages.forEach((message, mi) => {
      if (!Array.isArray(message.content)) return;
      message.content.forEach((part, pi) => {
        if (part.type === "tool-call")
          calls.set(part.toolCallId, {
            name: part.toolName,
            input: part.input,
          });
        if (
          message.role !== "tool" ||
          part.type !== "tool-result" ||
          !(
            PROJECTED_TOOLS.has(part.toolName) ||
            DEDUPLICATED_TOOLS.has(part.toolName)
          )
        )
          return;
        const text = textOutput(part.output);
        if (text == null) return;
        if (text.length > MAX_ENTRY_BYTES) return;
        // Keep the first search/listing intact, including every unique hit.
        const call = calls.get(part.toolCallId);
        const key =
          DEDUPLICATED_TOOLS.has(part.toolName) &&
          call?.name === part.toolName &&
          !/^error:/i.test(text)
            ? part.toolName +
              "\0" +
              stableInput(call.input) +
              "\0" +
              createHash("sha256").update(text).digest("hex")
            : undefined;
        candidates.push({
          message: mi,
          part: pi,
          callId: part.toolCallId,
          tool: part.toolName,
          text,
          key,
        });
      });
    });
    // Appending another tool result must not rewrite the previous prompt prefix.
    const first = new Map<string, string>();
    for (const entry of candidates)
      if (entry.key != null && !first.has(entry.key))
        first.set(entry.key, entry.callId);
    let projected: ModelMessage[] | undefined;
    const stats: ToolEvidenceStats = {
      originalChars: candidates.reduce(
        (sum, entry) => sum + entry.text.length,
        0,
      ),
      modelChars: 0,
      summarizedResults: 0,
      duplicateExcerpts: 0,
    };
    stats.modelChars = stats.originalChars;
    const pinned = new Set<string>();
    const visibleRanges = new Map<
      string,
      { start: number; lines: string[]; callId: string }[]
    >();
    for (const entry of candidates) {
      const duplicate =
        entry.key != null && first.get(entry.key) !== entry.callId;
      const summary = PROJECTED_TOOLS.has(entry.tool)
        ? summarizeToolText(entry.tool, entry.text)
        : entry.text;
      const range =
        entry.tool === "read_file" ? this.ranges.get(entry.callId) : undefined;
      let overlap:
        | { count: number; callId: string; start: number; suffix: string }
        | undefined;
      if (
        range &&
        range.digest === createHash("sha256").update(entry.text).digest("hex")
      ) {
        const lines = entry.text.replace(/\n$/, "").split("\n");
        const prior = visibleRanges.get(range.version) ?? [];
        for (const earlier of prior) {
          const offset = range.startLine - earlier.start;
          if (offset < 0 || offset >= earlier.lines.length) continue;
          const count = Math.min(lines.length, earlier.lines.length - offset);
          if (
            count <= (overlap?.count ?? 0) ||
            !lines
              .slice(0, count)
              .every((line, i) => line === earlier.lines[offset + i])
          )
            continue;
          overlap = {
            count,
            callId: earlier.callId,
            start: range.startLine,
            suffix: lines.slice(count).join("\n"),
          };
        }
        if (
          !duplicate &&
          summary === entry.text &&
          (!overlap || overlap.suffix.length + 700 >= entry.text.length)
        ) {
          prior.push({ start: range.startLine, lines, callId: entry.callId });
          visibleRanges.set(range.version, prior);
          overlap = undefined;
        }
      }
      if (!duplicate && !overlap && summary === entry.text) continue;
      if (
        (duplicate && entry.text.length < 1024) ||
        (!duplicate && !overlap && summary.length + 700 >= entry.text.length)
      )
        continue;
      const id = this.remember(entry.callId, entry.text, pinned);
      if (!id) continue; // Never hide data unless its original snapshot is retrievable.
      const header = `[Tool output snapshot ${id}; original ${entry.text.length} characters. read_tool_output(result_id="${id}", offset=0, limit=4000) retrieves exact saved output, not a new execution.]`;
      const errorPrefix =
        entry.tool !== "read_file" &&
        /^(?:error:|خطا:)/i.test(entry.text.trimStart())
          ? "Error: "
          : "";
      const value = duplicate
        ? `${header}\n[Duplicate excerpt omitted. Earlier ${entry.tool} result ${first.get(entry.key!)} returned identical text. Retrieve this snapshot for exact text.]`
        : overlap
          ? `${header}\n[Lines ${overlap.start}–${overlap.start + overlap.count - 1} already appear in read_file result ${overlap.callId} for the same file version. Remaining lines follow.]\n${overlap.suffix}`
          : `${errorPrefix}${header}\n[Summary only; omitted details may matter. Read the snapshot before diagnosing an omitted failure.]\n${summary}`;
      if (value.length >= entry.text.length) continue;
      stats.modelChars -= entry.text.length - value.length;
      if (duplicate || overlap) stats.duplicateExcerpts++;
      else stats.summarizedResults++;
      pinned.add(id);
      projected ??= [...messages];
      const message = projected[entry.message];
      const content = [
        ...(message.content as Extract<
          ModelMessage,
          { role: "tool" }
        >["content"]),
      ];
      const part = content[entry.part];
      if (part.type !== "tool-result") continue;
      content[entry.part] = { ...part, output: { type: "text", value } };
      projected[entry.message] = { ...message, role: "tool", content };
    }
    this.stats = stats;
    return projected ?? messages;
  }
}

export function bindToolEvidence(tools: ToolSet, store: ToolEvidenceStore) {
  if (tools.read_tool_output) toolsToStores.set(tools.read_tool_output, store);
}
export function projectToolEvidenceMessages(
  messages: ModelMessage[],
  tools: ToolSet,
): ModelMessage[] {
  const retrieval = tools.read_tool_output;
  return retrieval
    ? (toolsToStores.get(retrieval)?.project(messages) ?? messages)
    : messages;
}

export function toolEvidenceStats(
  tools: ToolSet,
): ToolEvidenceStats | undefined {
  return tools.read_tool_output
    ? toolsToStores.get(tools.read_tool_output)?.stats
    : undefined;
}
