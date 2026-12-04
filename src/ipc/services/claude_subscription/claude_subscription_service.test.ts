import { describe, expect, it } from "vitest";
import { extractClaudeText } from "./claude_subscription_service";

describe("extractClaudeText", () => {
  it("extracts partial deltas and complete assistant text without tool payloads", () => {
    expect(extractClaudeText({ event: { delta: { text: "Hello" } } })).toBe(
      "Hello",
    );
    expect(
      extractClaudeText({
        type: "assistant",
        message: {
          content: [
            { type: "text", text: "Hello" },
            { type: "tool_use", text: "ignored" },
          ],
        },
      }),
    ).toBe("Hello");
  });
});
