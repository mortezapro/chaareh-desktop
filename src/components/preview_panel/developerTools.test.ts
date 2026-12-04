import { describe, expect, it } from "vitest";
import { transformDeveloperText as run } from "./developerTools";

describe("developer tools", () => {
  it("formats, minifies and sorts nested JSON without changing array order", () => {
    expect(run("json-format", '{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(run("json-minify", '{ "a": 1 }')).toBe('{"a":1}');
    expect(run("json-sort", '{"z":[{"b":1,"a":2},3],"a":null}')).toBe(
      JSON.stringify({ a: null, z: [{ a: 2, b: 1 }, 3] }, null, 2),
    );
    expect(() => run("json-format", "{oops")).toThrow();
  });
  it("round trips Persian and emoji through UTF-8 Base64", () => {
    const input = "سلام دنیا 👋";
    expect(run("base64-decode", run("base64-encode", input))).toBe(input);
    expect(() => run("base64-decode", "%%%")).toThrow();
    expect(() => run("base64-decode", "/w==")).toThrow();
  });
  it("round trips URL components including reserved characters", () => {
    const input = "سلام + & /?=";
    expect(run("url-decode", run("url-encode", input))).toBe(input);
    expect(() => run("url-decode", "%GG")).toThrow();
  });
  it("converts timestamps with explicit units and timezone", () => {
    expect(run("unix-seconds", "0")).toBe("1970-01-01T00:00:00.000Z");
    expect(run("unix-ms", "1000")).toBe("1970-01-01T00:00:01.000Z");
    expect(run("iso-unix", "1970-01-01T03:30:00+03:30")).toBe("0");
    expect(() => run("unix-seconds", "")).toThrow();
    expect(() => run("unix-seconds", "1e999")).toThrow();
    expect(() => run("iso-unix", "2026-01-01T00:00:00")).toThrow();
  });
  it("deduplicates LF and CRLF lines and limits input size", () => {
    expect(run("unique-lines", "a\r\nb\r\na")).toBe("a\nb");
    expect(run("unique-lines", "a\nb\na")).toBe("a\nb");
    expect(() => run("json-format", "x".repeat(200001))).toThrow(/too large/);
  });
});
