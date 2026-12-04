// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/ipc/utils/token_utils", () => ({
  getContextWindow: async () => 128_000,
}));
import {
  getReviewerOutputBudget,
  reviewOutputBudget,
} from "./reviewer_context";

describe("current reviewer model context", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reserves output room for a small model and refuses oversized input without truncation", () => {
    expect(reviewOutputBudget("small diff", 8192)).toBe(2048);
    expect(() => reviewOutputBudget("a".repeat(30_000), 8192)).toThrow(
      "حجم تغییرات برای ظرفیت مدل جاری زیاد است",
    );
  });
  it("uses LM Studio's loaded capacity instead of a large cloud-model default", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: [{ id: "local", loaded_context_length: 8192 }],
        }),
      })),
    );
    await expect(
      getReviewerOutputBudget(
        { provider: "lmstudio", name: "local", effortLevel: "medium" },
        [{ role: "user", content: "x".repeat(30_000) }],
        new AbortController().signal,
      ),
    ).rejects.toThrow("۸٬۱۹۲");
  });
  it("keeps cancellation separate from discovery failure", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("aborted");
      }),
    );
    await expect(
      getReviewerOutputBudget(
        { provider: "lmstudio", name: "local", effortLevel: "medium" },
        [],
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
