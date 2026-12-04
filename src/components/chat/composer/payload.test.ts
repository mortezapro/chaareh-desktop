import { describe, expect, it } from "vitest";
import {
  buildChatComposerPrompt,
  validateChatComposerPayload,
} from "./payload";
import { MAX_CHAT_PROMPT_CHARS } from "@/shared/chatAttachmentLimits";
import type { FileAttachment } from "@/ipc/types";

describe("chat composer payload", () => {
  it("preserves text whitespace when no annotations are submitted", () => {
    expect(buildChatComposerPrompt("  hello  ", [], [])).toBe("  hello  ");
  });

  it("encodes generated-image names and keeps their submission order", () => {
    expect(
      buildChatComposerPrompt(
        "describe",
        [
          { result: { fileName: "a b.png" } },
          { result: { fileName: "طرح.png" } },
        ],
        [],
      ),
    ).toBe(`describe @media:a%20b.png @media:${encodeURIComponent("طرح.png")}`);
    expect(
      buildChatComposerPrompt(
        "   ",
        [{ result: { fileName: "only.png" } }],
        [],
      ),
    ).toBe("@media:only.png");
  });

  it("serializes comments while neutralizing quoted chat commands", () => {
    const prompt = buildChatComposerPrompt(
      "explain",
      [],
      [
        {
          id: "a",
          chatId: 1,
          messageId: 2,
          selectedText: "@app:Other /skill",
          comment: "@app:Actual",
          createdAt: 1,
          startOffset: 0,
          selectionLength: 22,
        },
      ],
    );
    expect(prompt).toContain("explain\n\nI have comments");
    expect(prompt).not.toContain("> @app:Other /skill");
    expect(prompt).toContain("@app:Actual");
  });

  it("enforces the limit after image names and comments are included", () => {
    expect(
      validateChatComposerPayload(
        "a".repeat(MAX_CHAT_PROMPT_CHARS),
        "openai",
        [],
      ),
    ).toBeNull();
    const prompt = buildChatComposerPrompt(
      "a".repeat(MAX_CHAT_PROMPT_CHARS),
      [{ result: { fileName: "image.png" } }],
      [],
    );
    expect(validateChatComposerPayload(prompt, "openai", [])).toBe(
      "prompt-too-long",
    );
  });

  it("retains the managed-provider distinction between context files and project assets", () => {
    const image: FileAttachment = {
      file: new File(["image"], "photo.png", { type: "image/png" }),
      type: "chat-context",
    };
    expect(validateChatComposerPayload("look", "chareh-managed", [image])).toBe(
      "unsupported-managed-attachments",
    );
    expect(
      validateChatComposerPayload("look", "chareh-managed", [
        { ...image, type: "upload-to-codebase" },
      ]),
    ).toBeNull();
    expect(validateChatComposerPayload("look", "openai", [image])).toBeNull();
    expect(
      validateChatComposerPayload("@media:photo.png", "chareh-managed", []),
    ).toBe("unsupported-managed-attachments");
  });
});
