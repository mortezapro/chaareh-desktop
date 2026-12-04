import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import fs from "node:fs";
import { chats, messages } from "@/db/schema";
import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { h } from "@/testing/hybrid.setup";

vi.unmock("@/ipc/services/chat_title_service");
const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: mocks.generateText,
}));
vi.mock("@/ipc/utils/get_model_client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ipc/utils/get_model_client")>()),
  getModelClient: vi.fn(async () => ({
    modelClient: { model: {}, builtinProviderId: "lmstudio" },
  })),
}));

import { scheduleMissingChatTitles } from "./chat_title_service";

describe("automatic chat naming persistence", () => {
  let harness: HybridChatHarness;
  const selection = {
    provider: "lmstudio",
    name: "local-title-model",
    effortLevel: "medium",
  };
  beforeAll(async () => {
    harness = await setupHybridChatHarness({
      electronMock: h,
      settings: { isTestMode: true },
    });
  }, 60_000);
  afterAll(async () => {
    await harness?.dispose();
  });

  async function createChat(title: string | null = null, withMessage = true) {
    const [chat] = await harness.db
      .insert(chats)
      .values({ appId: harness.appId, title, modelSelection: selection })
      .returning();
    if (withMessage)
      await harness.db.insert(messages).values({
        chatId: chat.id,
        role: "user",
        content: "یک ماشین حساب فارسی بساز",
      });
    return chat.id;
  }
  async function title(chatId: number) {
    return (
      await harness.db.query.chats.findFirst({ where: eq(chats.id, chatId) })
    )?.title;
  }

  it("names an existing untitled chat with a small tool-free model request", async () => {
    const id = await createChat();
    mocks.generateText.mockResolvedValueOnce({ text: "ساخت ماشین حساب فارسی" });
    await scheduleMissingChatTitles([id, id]);
    expect(await title(id)).toBe("ساخت ماشین حساب فارسی");
    expect(mocks.generateText).toHaveBeenCalledOnce();
    const request = mocks.generateText.mock.calls[0][0];
    expect(request.prompt).toContain("یک ماشین حساب فارسی بساز");
    expect(request.prompt.length).toBeLessThan(3200);
    expect(request.tools).toBeUndefined();
    expect(request.maxOutputTokens).toBe(96);
  });

  it("preserves a manual rename made while the model is answering", async () => {
    const id = await createChat();
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    mocks.generateText.mockImplementationOnce(async () => {
      started();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { text: "عنوان پیشنهادی مدل" };
    });
    const task = scheduleMissingChatTitles([id]);
    await entered;
    await harness.db
      .update(chats)
      .set({ title: "عنوان انتخابی من" })
      .where(eq(chats.id, id));
    release();
    await task;
    expect(await title(id)).toBe("عنوان انتخابی من");
  });

  it("leaves named and empty chats alone", async () => {
    const named = await createChat("عنوان دستی");
    const empty = await createChat(null, false);
    mocks.generateText.mockClear();
    await scheduleMissingChatTitles([named, empty]);
    expect(await title(named)).toBe("عنوان دستی");
    expect(await title(empty)).toBeNull();
    expect(mocks.generateText).not.toHaveBeenCalled();
  });

  it("does not recreate a title after chat messages are cleared during generation", async () => {
    const id = await createChat();
    mocks.generateText.mockImplementationOnce(async () => {
      await harness.db.delete(messages).where(eq(messages.chatId, id));
      return { text: "عنوان قدیمی" };
    });
    await scheduleMissingChatTitles([id]);
    expect(await title(id)).toBeNull();
  });

  it.each(["codex-subscription", "claude-subscription"])(
    "names %s chats in an isolated read-only session",
    async (provider) => {
      const id = await createChat();
      await harness.db
        .update(chats)
        .set({ modelSelection: { ...selection, provider } })
        .where(eq(chats.id, id));
      const service =
        provider === "codex-subscription"
          ? (await import("./codex_subscription/codex_subscription_service"))
              .codexSubscriptionService
          : (await import("./claude_subscription/claude_subscription_service"))
              .claudeSubscriptionService;
      const spy = vi.spyOn(service, "runTurn").mockResolvedValue({
        content: "طراحی ماشین حساب",
        threadId: "title-thread",
        sessionId: "title-session",
      });
      try {
        await scheduleMissingChatTitles([id]);
        expect(await title(id)).toBe("طراحی ماشین حساب");
        expect(spy).toHaveBeenCalledOnce();
        const input = spy.mock.calls[0][0];
        expect(input.readOnly).toBe(true);
        expect(input.cwd).not.toBe(harness.appDir);
        expect(fs.existsSync(input.cwd)).toBe(false);
      } finally {
        spy.mockRestore();
      }
    },
  );
});
