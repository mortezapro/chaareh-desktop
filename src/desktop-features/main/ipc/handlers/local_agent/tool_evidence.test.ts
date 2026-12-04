import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { ToolEvidenceStore, summarizeToolText } from "./tool_evidence";

function exchange(
  id: string,
  name: string,
  text: string,
  input: unknown = { path: "src/App.tsx" },
): ModelMessage[] {
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: id, toolName: name, input }],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: name,
          output: { type: "json", value: { type: "text", value: text } },
        },
      ],
    },
  ];
}
function output(messages: ModelMessage[], index = 1): string {
  const message = messages[index];
  if (message.role !== "tool") throw new Error("not tool output");
  const part = message.content[0];
  if (part.type !== "tool-result" || part.output.type !== "text")
    throw new Error("not projected text");
  return part.output.value;
}
function resultId(text: string) {
  return text.match(/result_[a-f0-9]{24}/)![0];
}

describe("model-only tool evidence", () => {
  it("keeps both snapshots when the same range is read after a change", () => {
    const old = "const oldValue = 1;\n".repeat(100);
    const updated = old.replace("oldValue", "newValue");
    const store = new ToolEvidenceStore();
    const first = exchange("a", "read_file", old);
    const second = exchange("b", "read_file", updated);
    store.recordFileRange("a", { startLine: 1, version: "old" }, old);
    expect(store.project(first)).toBe(first);
    store.recordFileRange("b", { startLine: 1, version: "new" }, updated);
    const messages = [...first, ...second];
    expect(store.project(messages)).toBe(messages);
  });
  it("replays only new lines for an overlapping read of the same verified version", () => {
    const lines = Array.from(
      { length: 160 },
      (_, i) => `const value${i} = "${"payload".repeat(5)}";`,
    );
    const early = lines.slice(0, 120).join("\n");
    const later = lines.slice(79).join("\n");
    const first = exchange("a", "read_file", early);
    const second = exchange("b", "read_file", later, {
      path: "src/App.tsx",
      start_line_one_indexed: 80,
    });
    const store = new ToolEvidenceStore();
    store.recordFileRange("a", { startLine: 1, version: "v1" }, early);
    store.recordFileRange("b", { startLine: 80, version: "v2" }, later);
    const messages = [...first, ...second];
    expect(store.project(messages)).toBe(messages);
    store.recordFileRange("b", { startLine: 80, version: "v1" }, later);
    const projected = store.project(messages);
    const compact = output(projected, 3);
    expect(projected[1]).toBe(first[1]);
    expect(compact).toContain("Lines 80–120 already appear");
    expect(compact).toContain(lines[120]);
    expect(compact).not.toContain(lines[79]);
    expect(
      store.read(resultId(compact), 0, 8000).split("\n").slice(1).join("\n"),
    ).toBe(later);
    expect(store.project(second)).toBe(second);
  });
  it.each(["grep", "list_files"])(
    "only omits byte-identical repeated %s output",
    (tool) => {
      const text = Array.from(
        { length: 300 },
        (_, i) => `src/modules/module-${i}.ts`,
      ).join("\n");
      const store = new ToolEvidenceStore();
      const first = exchange("a", tool, text);
      const changed = exchange("c", tool, text + "\nsrc/new.ts");
      const repeated = exchange("b", tool, text);
      const projected = store.project([...first, ...repeated, ...changed]);
      expect(projected[1]).toBe(first[1]);
      expect(projected[5]).toBe(changed[1]);
      const duplicate = output(projected, 3);
      expect(duplicate.length).toBeLessThan(text.length / 10);
      const saved = resultId(duplicate);
      expect(store.read(saved, 0, 8000).split("\n").slice(1).join("\n")).toBe(
        text,
      );
    },
  );
  it("leaves small results and the durable transcript untouched", () => {
    const store = new ToolEvidenceStore();
    const messages = exchange("a", "run_tests", "3 passed, 0 failed");
    expect(store.project(messages)).toBe(messages);
  });

  it("retains failure status, context and artifact paths with exact paginated recovery", () => {
    const text = [
      "Test run FAILED: 3 passed, 2 failed",
      ...Array.from(
        { length: 600 },
        (_, i) => `ordinary log ${i}: ` + "padding ".repeat(12),
      ),
      "Error: expected 5, received 7",
      "  at src/App.tsx:42",
      "Artifacts: test-results/error-context.md",
      "Next: fix the failure then run the same spec",
    ].join("\n");
    const messages = exchange("a", "run_tests", text);
    const canonical = JSON.stringify(messages);
    const store = new ToolEvidenceStore();
    const projected = store.project(messages);
    const summary = output(projected);
    expect(summary.length).toBeLessThan(text.length / 3);
    expect(summary).toContain("Test run FAILED");
    expect(summary).toContain("expected 5, received 7");
    expect(summary).toContain("src/App.tsx:42");
    expect(summary).toContain("test-results/error-context.md");
    expect(JSON.stringify(messages)).toBe(canonical);
    expect(store.stats.summarizedResults).toBe(1);
    expect(store.stats.originalChars).toBe(text.length);
    expect(store.stats.modelChars).toBe(summary.length);
    const id = resultId(summary);
    let recovered = "",
      offset = 0;
    for (;;) {
      const page = store.read(id, offset, 4000);
      recovered += page.slice(page.indexOf("\n") + 1);
      const next = page.match(/next_offset=(\d+)/);
      if (!next) break;
      offset = Number(next[1]);
    }
    expect(recovered).toBe(text);
  });

  it.each(["read_file", "read_files"])(
    "deduplicates identical %s excerpts without rewriting the prior prefix",
    (tool) => {
      const text = "const code = 1;\n".repeat(300);
      const messages = [
        ...exchange("a", tool, text),
        ...exchange("b", tool, text),
      ];
      const store = new ToolEvidenceStore();
      const prior = store.project(messages.slice(0, 2));
      const projected = store.project(messages);
      expect(projected.slice(0, 2)).toEqual(prior);
      expect(output(projected.slice(2))).toContain("Duplicate excerpt omitted");
      expect(projected[0]).toBe(messages[0]);
      // After compaction the surviving full result cannot refer to an absent result.
      const surviving = messages.slice(0, 2);
      expect(new ToolEvidenceStore().project(surviving)).toBe(surviving);
    },
  );

  it("does not confuse another path, app or changed version with an unchanged excerpt", () => {
    const text = "const code = 1;\n".repeat(300);
    const messages = [
      ...exchange("a", "read_file", text),
      ...exchange("b", "read_file", text, { path: "src/Other.tsx" }),
      ...exchange("c", "read_file", text, {
        path: "src/App.tsx",
        app_name: "other",
      }),
      ...exchange("d", "read_file", text + "updated"),
    ];
    expect(new ToolEvidenceStore().project(messages)).toBe(messages);
  });

  it("never reuses checks or treats equal logs as proof of current state", () => {
    const text = "Build passed\n" + "normal output\n".repeat(1000);
    const projected = new ToolEvidenceStore().project([
      ...exchange("a", "run_build", text),
      ...exchange("b", "run_build", text),
    ]);
    expect(output(projected)).not.toContain("Duplicate excerpt");
    expect(output(projected, 3)).not.toContain("Duplicate excerpt");
    expect(output(projected)).toContain("not a new execution");
  });

  it("keeps scopes isolated and refuses unknown/invalid retrieval ranges", () => {
    const a = new ToolEvidenceStore(),
      b = new ToolEvidenceStore();
    const projected = a.project(
      exchange("a", "run_build", "line\n".repeat(4000)),
    );
    const id = resultId(output(projected));
    expect(() => b.read(id)).toThrow(/unavailable/);
    expect(() => a.read(id, -1)).toThrow(/Invalid/);
    expect(() => a.read(id, 0, 1000000)).toThrow(/Invalid/);
  });

  it("preserves error classification and leaves output intact when it cannot retain an exact snapshot", () => {
    const text =
      "Error: verification could not complete\n" +
      "diagnostic context\n".repeat(3000);
    const messages = exchange("failed", "run_type_checks", text);
    const store = new ToolEvidenceStore();
    expect(output(store.project(messages))).toMatch(/^Error: /);
    expect(new ToolEvidenceStore(100).project(messages)).toBe(messages);
    const dense = exchange("large", "run_tests", "خطا".repeat(100000));
    expect(new ToolEvidenceStore().project(dense)).toBe(dense);
  });

  it("finds an omitted diagnostic without replaying the source or fetching the entire snapshot", () => {
    const text =
      "ordinary line\n".repeat(1000) +
      "special failure in the middle\n" +
      "ordinary line\n".repeat(1000);
    const store = new ToolEvidenceStore();
    const summary = output(store.project(exchange("a", "run_tests", text)));
    const id = resultId(summary);
    expect(store.read(id, 0, 1000, "special failure")).toContain(
      "special failure in the middle",
    );
    expect(store.read(id, 0, 1000, "missing literal")).toContain("not found");
  });

  it("does not evict snapshots already referenced by the same projected request", () => {
    const store = new ToolEvidenceStore(30000, 1);
    const text = "build output\n".repeat(1500);
    const messages = [
      ...exchange("a", "run_build", text),
      ...exchange("b", "run_build", text + "different"),
    ];
    const projected = store.project(messages);
    expect(store.read(resultId(output(projected)))).toContain("build output");
    expect(projected[3]).toBe(messages[3]);
  });

  it("preserves Unicode at retrieval boundaries and keeps explicit omission notices", () => {
    const text = "a".repeat(255) + "😀".repeat(5000);
    const store = new ToolEvidenceStore();
    const projected = store.project(exchange("a", "run_tests", text));
    const page = store.read(resultId(output(projected)), 0, 256);
    expect(page).toContain("next_offset=255");
    expect(page.endsWith("a")).toBe(true);
    expect(summarizeToolText("run_tests", text)).toContain("omitted");
  });
});
