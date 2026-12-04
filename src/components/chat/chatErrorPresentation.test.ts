import { describe, expect, it } from "vitest";
import {
  chatErrorPresentation,
  localizedErrorText,
} from "./chatErrorPresentation";
import faErrors from "@/i18n/locales/fa/errors.json";

describe("chat error classification", () => {
  it.each([
    ["fetch failed", "network"],
    ["ETIMEDOUT", "network"],
    ["invalid API key", "auth"],
    ["insufficient_quota", "providerQuota"],
    ["Resource has been exhausted", "rateLimit"],
    ["model does not exist", "modelUnavailable"],
    ["maximum context length exceeded", "contextLimit"],
    ["exceed_context_size_error", "contextLimit"],
    [
      "request (18175 tokens) exceeds the available context size (8192 tokens), try increasing it",
      "contextLimit",
    ],
    ["AbortError: request aborted", "cancelled"],
    ["selectedModel is not defined", "internal"],
    ["unknown failure", "generic"],
  ])("classifies %s as %s", (error, category) => {
    expect(chatErrorPresentation(error).category).toBe(category);
  });
  it("removes the English wrapper around a Persian message", () => {
    expect(
      chatErrorPresentation(
        "Sorry, there was an error processing your request: خطایی رخ داد",
      ),
    ).toEqual({ category: "passthrough", text: "خطایی رخ داد" });
  });
  it("bounds classification work on very long diagnostics", () => {
    expect(
      chatErrorPresentation("x".repeat(100_000) + " fetch failed").category,
    ).toBe("generic");
  });
  it("explains the actual LM Studio context failure with Persian token counts", () => {
    const error =
      'Engine protocol predict request returned 400: {"error":{"message":"request (18175 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":18175,"n_ctx":8192}}';
    const message = localizedErrorText(error);
    expect(message).toContain("۱۸٬۱۷۵");
    expect(message).toContain("۸٬۱۹۲");
    expect(message).toContain("ظرفیت");
    expect(message).not.toMatch(/[A-Za-z]/);
  });
  it("extracts counts from a plain-text LM Studio diagnostic", () => {
    expect(
      localizedErrorText(
        "request (18175 tokens) exceeds the available context size (8192 tokens)",
      ),
    ).toContain("۸٬۱۹۲");
  });
  it.each([
    "exceed_context_size_error",
    'exceed_context_size_error {"n_prompt_tokens":0,"n_ctx":8192}',
    'exceed_context_size_error {"n_prompt_tokens":99999999999999999999,"n_ctx":8192}',
  ])(
    "uses actionable guidance when counts are missing or invalid: %s",
    (error) => {
      expect(localizedErrorText(error)).toBe(faErrors.chat.contextLimit);
    },
  );
});
