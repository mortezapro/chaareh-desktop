import { cleanFullResponse } from "@/ipc/utils/cleanFullResponse";
import { describe, it, expect } from "vitest";

describe("cleanFullResponse", () => {
  it("should replace < characters in chareh-write attributes", () => {
    const input = `<chareh-write path="src/file.tsx" description="Testing <a> tags.">content</chareh-write>`;
    const expected = `<chareh-write path="src/file.tsx" description="Testing ＜a＞ tags.">content</chareh-write>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should replace < characters in multiple attributes", () => {
    const input = `<chareh-write path="src/<component>.tsx" description="Testing <div> tags.">content</chareh-write>`;
    const expected = `<chareh-write path="src/＜component＞.tsx" description="Testing ＜div＞ tags.">content</chareh-write>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle multiple nested HTML tags in a single attribute", () => {
    const input = `<chareh-write path="src/file.tsx" description="Testing <div> and <span> and <a> tags.">content</chareh-write>`;
    const expected = `<chareh-write path="src/file.tsx" description="Testing ＜div＞ and ＜span＞ and ＜a＞ tags.">content</chareh-write>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle complex example with mixed content", () => {
    const input = `
      BEFORE TAG
  <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx" description="Updating Highlands neighborhood page to use <a> tags.">
import React from 'react';
</chareh-write>
AFTER TAG
    `;

    const expected = `
      BEFORE TAG
  <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx" description="Updating Highlands neighborhood page to use ＜a＞ tags.">
import React from 'react';
</chareh-write>
AFTER TAG
    `;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle other چاره tag types", () => {
    const input = `<chareh-rename from="src/<old>.tsx" to="src/<new>.tsx"></chareh-rename>`;
    const expected = `<chareh-rename from="src/＜old＞.tsx" to="src/＜new＞.tsx"></chareh-rename>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle chareh-delete tags", () => {
    const input = `<chareh-delete path="src/<component>.tsx"></chareh-delete>`;
    const expected = `<chareh-delete path="src/＜component＞.tsx"></chareh-delete>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should not affect content outside چاره tags", () => {
    const input = `Some text with <regular> HTML tags. <chareh-write path="test.tsx" description="With <nested> tags.">content</chareh-write> More <html> here.`;
    const expected = `Some text with <regular> HTML tags. <chareh-write path="test.tsx" description="With ＜nested＞ tags.">content</chareh-write> More <html> here.`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle empty attributes", () => {
    const input = `<chareh-write path="src/file.tsx">content</chareh-write>`;
    const expected = `<chareh-write path="src/file.tsx">content</chareh-write>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });

  it("should handle attributes without < characters", () => {
    const input = `<chareh-write path="src/file.tsx" description="Normal description">content</chareh-write>`;
    const expected = `<chareh-write path="src/file.tsx" description="Normal description">content</chareh-write>`;

    const result = cleanFullResponse(input);
    expect(result).toBe(expected);
  });
});
