import { describe, expect, it } from "vitest";
import { buildSnippetFromMatch } from "./search_snippets";

describe("app file search snippets", () => {
  it("converts ripgrep UTF-8 byte offsets for Persian text and emoji", () => {
    const before = "سلام 🌱 ";
    const match = "چاره";
    expect(
      buildSnippetFromMatch({
        lineText: `${before}${match}  آماده است\r\n`,
        start: Buffer.byteLength(before),
        end: Buffer.byteLength(before + match),
        lineNumber: 7,
      }),
    ).toEqual({ before: "سلام 🌱", match, after: "آماده است", line: 7 });
  });

  it("bounds an oversized end offset and normalizes whitespace in the display", () => {
    expect(
      buildSnippetFromMatch({
        lineText: "  before\tmatch\n",
        start: Buffer.byteLength("  before\t"),
        end: 1000,
        lineNumber: 1,
      }),
    ).toEqual({ before: "before", match: "match", after: "", line: 1 });
  });
});
