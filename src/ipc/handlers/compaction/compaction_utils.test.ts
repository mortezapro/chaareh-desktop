import { describe, it, expect } from "vitest";
import {
  getPostCompactionMessages,
  prepareCompactionInput,
} from "@/ipc/handlers/compaction/compaction_utils";

describe("compaction input projection", () => {
  it("replaces copied source with retrievable evidence while retaining path, intent and failure", () => {
    const source = "const value = 1;\n".repeat(500);
    const input = [
      {
        role: "assistant",
        content: `<chareh-write path="src/app.ts" description="Implement search">${source}</chareh-write>\nError: permission denied`,
      },
    ];
    const output = prepareCompactionInput(input)[0].content;
    expect(output).toContain('path="src/app.ts"');
    expect(output).toContain('description="Implement search"');
    expect(output).toContain("original transcript message 1");
    expect(output).toContain("attempted write");
    expect(output).toContain("Error: permission denied");
    expect(output.length).toBeLessThan(input[0].content.length / 2);
    expect(input[0].content).toContain(source);
  });
  it("preserves user constraints, errors and distinct evidence while removing repeated input", () => {
    const block = "```text\n" + "result evidence\n".repeat(100) + "```";
    const messages = [
      {
        role: "user",
        content: "Keep <think>this exact constraint</think> " + block,
      },
      {
        role: "assistant",
        content:
          "<think>internal reasoning</think>Command failed: exit 1\n" + block,
      },
      {
        role: "assistant",
        content: "A second attempt failed: exit 2\n" + block,
      },
      {
        role: "assistant",
        content: "```html\n<think>literal source</think>\n```",
      },
    ];
    const before = structuredClone(messages);
    const projected = prepareCompactionInput(messages);
    expect(messages).toEqual(before);
    expect(projected[0]).toEqual(messages[0]);
    expect(projected[1].content).toContain(block);
    expect(projected[1].content).not.toContain("internal reasoning");
    expect(projected[2].content).toContain("exit 2");
    expect(projected[2].content).toContain("transcript message 2");
    expect(projected[2].content.length).toBeLessThan(
      messages[2].content.length,
    );
    expect(projected[3]).toEqual(messages[3]);
  });
  it("retains incomplete reasoning and different blocks rather than guessing", () => {
    const messages = [
      { role: "assistant", content: "<think>unfinished evidence" },
    ];
    expect(prepareCompactionInput(messages)).toEqual(messages);
  });
});

type Msg = { id: number; role: string; isCompactionSummary: boolean | null };

function msg(
  id: number,
  role: string,
  isCompactionSummary: boolean | null = null,
): Msg {
  return { id, role, isCompactionSummary };
}

describe("getPostCompactionMessages", () => {
  it("returns all messages when there is no compaction summary", () => {
    const messages = [
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"),
      msg(4, "assistant"),
    ];
    expect(getPostCompactionMessages(messages)).toEqual(messages);
  });

  it("returns empty array when given empty input", () => {
    expect(getPostCompactionMessages([])).toEqual([]);
  });

  it("filters pre-compaction messages and keeps summary + triggering user message + subsequent", () => {
    // Scenario: messages 1-4 are pre-compaction, 5 is the triggering user msg,
    // 6 is the placeholder assistant, 7 is the compaction summary (highest ID)
    const messages = [
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"),
      msg(4, "assistant"),
      msg(5, "user"), // triggering user message
      msg(6, "assistant"), // placeholder
      msg(7, "assistant", true), // compaction summary
    ];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([
      msg(5, "user"),
      msg(6, "assistant"),
      msg(7, "assistant", true),
    ]);
  });

  it("includes messages after the compaction summary", () => {
    const messages = [
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"), // triggering user message
      msg(4, "assistant"), // placeholder
      msg(5, "assistant", true), // compaction summary
      msg(6, "user"), // new message after compaction
      msg(7, "assistant"), // response after compaction
    ];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([
      msg(3, "user"),
      msg(4, "assistant"),
      msg(5, "assistant", true),
      msg(6, "user"),
      msg(7, "assistant"),
    ]);
  });

  it("handles re-compaction: uses latest summary and excludes older summaries", () => {
    // First compaction produced summary at id=5, second compaction at id=10
    const messages = [
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"),
      msg(4, "assistant"),
      msg(5, "assistant", true), // first compaction summary
      msg(6, "user"),
      msg(7, "assistant"),
      msg(8, "user"), // triggering user message for second compaction
      msg(9, "assistant"), // placeholder
      msg(10, "assistant", true), // second compaction summary (latest)
    ];
    const result = getPostCompactionMessages(messages);
    // Should use id=10 as latest summary, id=8 as triggering user msg
    // Excludes id=5 (older compaction summary)
    expect(result).toEqual([
      msg(8, "user"),
      msg(9, "assistant"),
      msg(10, "assistant", true),
    ]);
  });

  it("handles compaction summary with no preceding user message", () => {
    // Edge case: compaction summary is the first message (shouldn't happen in
    // practice, but the function handles it gracefully)
    const messages = [
      msg(1, "assistant", true), // compaction summary
      msg(2, "user"),
      msg(3, "assistant"),
    ];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([
      msg(1, "assistant", true),
      msg(2, "user"),
      msg(3, "assistant"),
    ]);
  });

  it("handles compaction summary as the only message", () => {
    const messages = [msg(1, "assistant", true)];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([msg(1, "assistant", true)]);
  });

  it("treats isCompactionSummary: null and false the same (not a summary)", () => {
    const messages = [
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"),
      { id: 4, role: "assistant", isCompactionSummary: false },
      msg(5, "assistant", true), // compaction summary
    ];
    const result = getPostCompactionMessages(messages);
    // id=3 is the triggering user message
    expect(result).toEqual([
      msg(3, "user"),
      { id: 4, role: "assistant", isCompactionSummary: false },
      msg(5, "assistant", true),
    ]);
  });

  it("excludes all older compaction summaries in multi-compaction scenario", () => {
    // Three compactions have occurred
    const messages = [
      msg(1, "user"),
      msg(2, "assistant", true), // 1st compaction
      msg(3, "user"),
      msg(4, "assistant"),
      msg(5, "assistant", true), // 2nd compaction
      msg(6, "user"),
      msg(7, "assistant"),
      msg(8, "user"), // triggering user message
      msg(9, "assistant"), // placeholder
      msg(10, "assistant", true), // 3rd compaction (latest)
      msg(11, "user"),
      msg(12, "assistant"),
    ];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([
      msg(8, "user"),
      msg(9, "assistant"),
      msg(10, "assistant", true),
      msg(11, "user"),
      msg(12, "assistant"),
    ]);
    // Verify older summaries are excluded
    expect(result.find((m) => m.id === 2)).toBeUndefined();
    expect(result.find((m) => m.id === 5)).toBeUndefined();
  });

  it("handles non-contiguous IDs", () => {
    const messages = [
      msg(10, "user"),
      msg(20, "assistant"),
      msg(30, "user"),
      msg(40, "assistant"),
      msg(50, "user"), // triggering user message
      msg(60, "assistant"), // placeholder
      msg(70, "assistant", true), // compaction summary
      msg(80, "user"),
    ];
    const result = getPostCompactionMessages(messages);
    expect(result).toEqual([
      msg(50, "user"),
      msg(60, "assistant"),
      msg(70, "assistant", true),
      msg(80, "user"),
    ]);
  });
});
