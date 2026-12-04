import { describe, expect, it } from "vitest";
import {
  creditInputValue,
  creditPercent,
  parseCreditInput,
} from "./credit-input";

describe("exact credit budget input", () => {
  it.each([
    ["25", "25000000"],
    ["۲۵٫۵", "25500000"],
    ["٢٥.٥", "25500000"],
    ["0.000001", "1"],
    ["9223372036854.775807", "9223372036854775807"],
  ])("parses %s without floating point", (input, result) => {
    expect(parseCreditInput(input)).toBe(result);
    expect(parseCreditInput(creditInputValue(result))).toBe(result);
  });
  it.each([
    "",
    "0",
    "-1",
    "1e2",
    "1,000",
    "0.0000001",
    "9223372036854.775808",
    "01",
    "Infinity",
  ])("rejects %s", (input) => expect(parseCreditInput(input)).toBeNull());
  it("bounds the visual meter using exact integer arithmetic", () => {
    expect(creditPercent("9007199254740993", "90071992547409930")).toBe(10);
    expect(creditPercent("20", "10")).toBe(100);
    expect(creditPercent("1", "0")).toBe(0);
  });
});
