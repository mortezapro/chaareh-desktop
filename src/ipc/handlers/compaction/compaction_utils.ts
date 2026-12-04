/**
 * Shared utilities for context compaction.
 */

/** Reduce paid summary input without discarding user instructions or tool evidence.
 * The original transcript is backed up separately. Live provider tool reasoning
 * is retained by the caller and is never changed by this projection.
 */
export function prepareCompactionInput<
  T extends { role: string; content: string },
>(messages: T[]): T[] {
  const blocks = new Map<string, number>();
  return messages.map((message, index) => {
    if (message.role !== "assistant") return message;
    const content = message.content
      // Source payloads remain in the original backup and workspace. Retain
      // call metadata and surrounding results; a write tag is only an attempt.
      .replace(
        /(<chareh-write\b[^>]*>)([\s\S]*?)(<\/chareh-write>)/g,
        (full, open: string, body: string, close: string) => {
          if (body.length < 2048) return full;
          return `${open}\n[Source payload archived in original transcript message ${index + 1}; ${body.length} characters. Read the archived payload or current file only if needed. This records an attempted write; preserve its separate execution outcome.]\n${close}`;
        },
      )
      .replace(
        /(```[\s\S]*?```)|<think>[\s\S]*?<\/think>/g,
        (_match, code: string | undefined) => code ?? "",
      )
      .replace(/```[^\n]*\n[\s\S]*?\n```/g, (block) => {
        if (block.length < 1024) return block;
        const previous = blocks.get(block);
        if (previous !== undefined)
          return `[Exact repeated code/log block; identical full content appears in transcript message ${previous}.]`;
        blocks.set(block, index + 1);
        return block;
      });
    return content === message.content ? message : { ...message, content };
  });
}

/**
 * Filter messages to only include those after the latest compaction boundary.
 *
 * Uses ID-based filtering instead of position-based slicing because the
 * createdAt column has second precision (stored as Unix seconds). When
 * the compaction summary's timestamp rounds to a full second earlier,
 * it can sort before pre-compaction messages in the createdAt-ordered array,
 * causing slice() to include everything.
 *
 * Since message IDs are auto-incrementing, the compaction summary always has
 * a higher ID than all pre-compaction messages. The user message that triggered
 * compaction processing (and its placeholder) were inserted before the compaction
 * summary, so they have lower IDs — but they should be included.
 *
 * Strategy: find the last user message (by ID) inserted before the compaction
 * summary. This is the message whose processing triggered compaction. Include it,
 * all subsequent non-summary messages, and the compaction summary itself.
 */
export function getPostCompactionMessages<
  T extends { id: number; role: string; isCompactionSummary: boolean | null },
>(messages: T[]): T[] {
  // Find the latest compaction summary by highest ID
  const latestSummary = messages
    .filter((m) => m.isCompactionSummary)
    .sort((a, b) => b.id - a.id)[0];

  if (!latestSummary) {
    return messages;
  }

  // Find the last user message (by ID) before the compaction summary.
  // This is the message that triggered compaction processing.
  const triggeringUserMsg = messages
    .filter((m) => m.role === "user" && m.id < latestSummary.id)
    .sort((a, b) => b.id - a.id)[0];

  if (triggeringUserMsg) {
    // Include: the compaction summary + all messages with id >= triggering user message
    // (excluding older compaction summaries from prior compactions)
    return messages.filter(
      (m) =>
        m.id === latestSummary.id ||
        (m.id >= triggeringUserMsg.id && !m.isCompactionSummary),
    );
  }

  // No user message before compaction — include everything from summary onward by ID
  return messages.filter((m) => m.id >= latestSummary.id);
}
