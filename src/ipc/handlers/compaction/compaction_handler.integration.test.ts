import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { setDatabaseForTesting } from "@/db";
import { apps, chats, messages } from "@/db/schema";
import { createInMemoryTestDb, type TestDb } from "@/testing/test_db";

const {
  mockSafeSend,
  mockStorePreCompactionMessages,
  mockStreamText,
  mockGetModelClient,
  settingsState,
} = vi.hoisted(() => ({
  mockSafeSend: vi.fn(),
  mockStorePreCompactionMessages: vi.fn(
    async (
      _appPath: string,
      _chatId: number,
      _messages: { role: string; content: string }[],
    ) => ".chareh/chats/1/compaction-test.md",
  ),
  mockStreamText: vi.fn(),
  mockGetModelClient: vi.fn(async () => ({
    modelClient: {
      model: {},
      builtinProviderId: "test-provider",
    },
  })),
  settingsState: {
    current: {
      selectedModel: { provider: "anthropic", name: "test-model" },
    } as Record<string, unknown>,
  },
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (...args: unknown[]) => ({
      finishReason: Promise.resolve("stop"),
      ...mockStreamText(...args),
    }),
  };
});

vi.mock("@/main/settings", () => ({
  readSettings: () => settingsState.current,
}));

vi.mock("@/ipc/utils/get_model_client", () => ({
  getModelClient: mockGetModelClient,
}));

// Model discovery is an external boundary, not part of summary persistence.
// Keep the real effort resolution and threshold functions deterministic.
vi.mock("@/ipc/utils/findLanguageModel", () => ({
  findLanguageModel: async (model: { name: string }) => ({
    apiName: model.name,
    displayName: model.name,
    type: "cloud",
    contextWindow: 1_048_576,
    effortSettings: {
      defaultEffortLevel: model.name === "gpt-5.6-luna" ? "high" : "medium",
      possibleEffortLevels: ["low", "medium", "high"],
    },
  }),
}));

vi.mock("@/ipc/utils/provider_options", () => ({
  chareh_INTERNAL_REQUEST_ID_HEADER: "x-chareh-request-id",
  getAiHeaders: () => ({}),
  getProviderOptions: () => ({}),
}));

vi.mock("@/ipc/utils/safe_sender", () => ({
  safeSend: mockSafeSend,
}));

vi.mock("@/ipc/utils/stream_text_utils", () => ({
  cancelOrphanedBaseStream: vi.fn(),
  fastTextOutput: () => undefined,
}));

vi.mock("./compaction_storage", () => ({
  formatAsTranscript: vi.fn(() => "test transcript"),
  storePreCompactionMessages: mockStorePreCompactionMessages,
}));

import { formatAsTranscript } from "./compaction_storage";

import {
  checkAndMarkForCompaction,
  performCompaction,
} from "./compaction_handler";

function textStream(chunks: string[]): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        yield chunk;
      }
    },
  };
}

describe("performCompaction", () => {
  let testDb: TestDb;
  let chatId: number;

  it("backs up full source before projecting a smaller summary input", async () => {
    const source = "export const value = 1;\n".repeat(500);
    await testDb.insert(messages).values({
      chatId,
      role: "assistant",
      content: `<chareh-write path="src/app.ts">${source}</chareh-write>\nError: write failed`,
    });
    mockStreamText.mockReturnValue({
      textStream: textStream([
        "Source write failed; inspect archived payload.",
      ]),
    });
    expect(
      await performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "request-id",
      ),
    ).toMatchObject({ success: true });
    const backup = mockStorePreCompactionMessages.mock.calls.at(
      -1,
    )?.[2] as unknown as { content: string }[];
    expect(backup.some((message) => message.content.includes(source))).toBe(
      true,
    );
    const projected = vi.mocked(formatAsTranscript).mock.calls.at(-1)?.[0];
    expect(projected?.some((message) => message.content.includes(source))).toBe(
      false,
    );
    expect(
      projected?.some((message) =>
        message.content.includes("Error: write failed"),
      ),
    ).toBe(true);
  });

  beforeEach(() => {
    testDb = createInMemoryTestDb();
    setDatabaseForTesting(testDb);

    const app = testDb
      .insert(apps)
      .values({ name: "Test app", path: "test-app" })
      .returning()
      .get();
    const chat = testDb
      .insert(chats)
      .values({ appId: app.id, pendingCompaction: true })
      .returning()
      .get();
    chatId = chat.id;
    testDb
      .insert(messages)
      .values([
        { chatId, role: "user", content: "Original question" },
        { chatId, role: "assistant", content: "Original answer" },
      ])
      .run();

    mockStreamText.mockReset();
    mockSafeSend.mockClear();
    mockStorePreCompactionMessages.mockClear();
    mockGetModelClient.mockClear();
    settingsState.current = {
      selectedModel: { provider: "anthropic", name: "test-model" },
    };
  });

  afterEach(() => {
    setDatabaseForTesting(null);
    testDb.$client.close();
  });

  const loadChat = () =>
    testDb.query.chats.findFirst({ where: eq(chats.id, chatId) });

  const loadSummaryMessages = () =>
    testDb.query.messages
      .findMany({
        where: eq(messages.chatId, chatId),
      })
      .then((rows) => rows.filter((message) => message.isCompactionSummary));

  it("marks managed history at 48k and summarizes with the funded managed model", async () => {
    settingsState.current = {
      selectedModel: { provider: "chareh-managed", name: "chareh/ai" },
      enablecharehPro: true,
      providerSettings: { auto: { apiKey: { value: "legacy-key" } } },
    };
    await testDb
      .update(chats)
      .set({ pendingCompaction: false })
      .where(eq(chats.id, chatId));
    expect(await checkAndMarkForCompaction(chatId, 47_999)).toBe(false);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: false,
    });
    expect(await checkAndMarkForCompaction(chatId, 48_000)).toBe(true);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
    });
    mockStreamText.mockReturnValue({
      textStream: textStream(["Managed summary"]),
    });
    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
    );
    expect(result).toMatchObject({ success: true, summary: "Managed summary" });
    expect(mockStreamText.mock.calls.at(-1)?.[0]).not.toHaveProperty(
      "maxOutputTokens",
    );
    expect(mockGetModelClient).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "chareh-managed",
        name: "chareh/ai",
      }),
      expect.anything(),
      expect.objectContaining({ provider: "chareh-managed" }),
    );
  });

  it("aborts mid-summary without persisting or broadcasting and retains the pending mark", async () => {
    const controller = new AbortController();
    mockStreamText.mockReturnValue({
      textStream: textStream(["partial", "ignored"]),
    });

    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
      () => controller.abort(),
      { abortSignal: controller.signal },
    );

    expect(result).toEqual({
      success: false,
      aborted: true,
      error: "Compaction aborted",
    });
    expect(mockStreamText).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: controller.signal }),
    );
    await expect(loadSummaryMessages()).resolves.toEqual([]);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
      compactedAt: null,
      compactionBackupPath: null,
    });
    expect(mockSafeSend).not.toHaveBeenCalled();
  });

  it("bails immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
      undefined,
      { abortSignal: controller.signal },
    );

    expect(result).toEqual({
      success: false,
      aborted: true,
      error: "Compaction aborted",
    });
    expect(mockStreamText).not.toHaveBeenCalled();
    expect(mockStorePreCompactionMessages).not.toHaveBeenCalled();
    await expect(loadSummaryMessages()).resolves.toEqual([]);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
      compactedAt: null,
      compactionBackupPath: null,
    });
    expect(mockSafeSend).not.toHaveBeenCalled();
  });

  it("preserves the normal compaction path", async () => {
    const controller = new AbortController();
    mockStreamText.mockReturnValue({
      textStream: textStream(["Complete summary"]),
    });

    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
      undefined,
      { abortSignal: controller.signal },
    );

    expect(result).toMatchObject({
      success: true,
      summary: "Complete summary",
      backupPath: ".chareh/chats/1/compaction-test.md",
    });
    await expect(loadSummaryMessages()).resolves.toHaveLength(1);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: false,
      compactionBackupPath: ".chareh/chats/1/compaction-test.md",
    });
    expect(mockSafeSend).toHaveBeenCalledWith(
      expect.anything(),
      "chat:compaction:complete",
      {
        chatId,
        backupPath: ".chareh/chats/1/compaction-test.md",
      },
    );
  });

  it("retains original history and the pending mark when the summary hits its output cap", async () => {
    mockStreamText.mockReturnValue({
      textStream: textStream(["Incomplete task state"]),
      finishReason: Promise.resolve("length"),
    });
    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
    );
    expect(result.success).toBe(false);
    await expect(loadSummaryMessages()).resolves.toEqual([]);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
    });
    expect(mockSafeSend).not.toHaveBeenCalled();
  });

  it("summarizes with the user's selected model for non-Pro users", async () => {
    mockStreamText.mockReturnValue({
      textStream: textStream(["Complete summary"]),
    });

    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
    );

    expect(result).toMatchObject({ success: true });
    expect(mockGetModelClient).toHaveBeenCalledWith(
      {
        provider: "anthropic",
        name: "test-model",
        effortLevel: "medium",
      },
      {
        selectedModel: {
          provider: "anthropic",
          name: "test-model",
          effortLevel: "medium",
        },
      },
      {
        provider: "anthropic",
        name: "test-model",
        effortLevel: "medium",
      },
    );
  });

  it("pins the benchmarked compaction model for چاره Pro users", async () => {
    settingsState.current = {
      selectedModel: { provider: "anthropic", name: "test-model" },
      enablecharehPro: true,
      providerSettings: { auto: { apiKey: { value: "chareh-pro-key" } } },
    };
    mockStreamText.mockReturnValue({
      textStream: textStream(["Complete summary"]),
    });

    const result = await performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "request-id",
    );

    expect(result).toMatchObject({ success: true });
    expect(mockGetModelClient).toHaveBeenCalledWith(
      {
        provider: "openai",
        name: "gpt-5.6-luna",
        effortLevel: "high",
      },
      {
        enablecharehPro: true,
        providerSettings: { auto: { apiKey: { value: "chareh-pro-key" } } },
        selectedModel: {
          provider: "openai",
          name: "gpt-5.6-luna",
          effortLevel: "high",
        },
      },
      {
        provider: "openai",
        name: "gpt-5.6-luna",
        effortLevel: "high",
      },
    );
  });

  it("single-flights concurrent compaction attempts for one chat", async () => {
    let releaseSummary!: () => void;
    const summaryGate = new Promise<void>((resolve) => {
      releaseSummary = resolve;
    });
    mockStreamText.mockReturnValue({
      textStream: {
        async *[Symbol.asyncIterator]() {
          await summaryGate;
          yield "Only summary";
        },
      },
    });

    const winner = performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "winner-request",
    );
    await vi.waitFor(() => expect(mockStreamText).toHaveBeenCalledOnce());

    await expect(
      performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "loser-request",
      ),
    ).resolves.toEqual({ success: false, skipped: true });

    releaseSummary();
    await expect(winner).resolves.toMatchObject({
      success: true,
      summary: "Only summary",
    });
    await expect(loadSummaryMessages()).resolves.toHaveLength(1);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: false,
    });
    expect(mockSafeSend).toHaveBeenCalledTimes(1);
  });

  it("allows a third attempt after the winner aborts and retains the pending mark", async () => {
    const controller = new AbortController();
    let releaseAbortedSummary!: () => void;
    const abortedSummaryGate = new Promise<void>((resolve) => {
      releaseAbortedSummary = resolve;
    });
    mockStreamText.mockReturnValueOnce({
      textStream: {
        async *[Symbol.asyncIterator]() {
          yield "partial";
          await abortedSummaryGate;
          yield "ignored";
        },
      },
    });

    const winner = performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "winner-request",
      () => controller.abort(),
      { abortSignal: controller.signal },
    );
    await vi.waitFor(() => expect(controller.signal.aborted).toBe(true));

    await expect(
      performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "loser-request",
      ),
    ).resolves.toEqual({ success: false, skipped: true });

    releaseAbortedSummary();
    await expect(winner).resolves.toEqual({
      success: false,
      aborted: true,
      error: "Compaction aborted",
    });
    await expect(loadSummaryMessages()).resolves.toEqual([]);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
    });

    mockStreamText.mockReturnValueOnce({
      textStream: textStream(["Retried summary"]),
    });
    await expect(
      performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "third-request",
      ),
    ).resolves.toMatchObject({
      success: true,
      summary: "Retried summary",
    });
    await expect(loadSummaryMessages()).resolves.toHaveLength(1);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: false,
    });
    expect(mockSafeSend).toHaveBeenCalledTimes(1);
  });

  it("allows a third attempt after the winner fails and retains the pending mark", async () => {
    let rejectSummary!: () => void;
    const summaryFailureGate = new Promise<void>((resolve) => {
      rejectSummary = resolve;
    });
    mockStreamText.mockReturnValueOnce({
      textStream: {
        async *[Symbol.asyncIterator]() {
          await summaryFailureGate;
          yield await Promise.reject(new Error("provider failed"));
        },
      },
    });

    const winner = performCompaction(
      { sender: {} } as never,
      chatId,
      "/tmp/test-app",
      "winner-request",
    );
    await vi.waitFor(() => expect(mockStreamText).toHaveBeenCalledOnce());

    await expect(
      performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "loser-request",
      ),
    ).resolves.toEqual({ success: false, skipped: true });

    rejectSummary();
    await expect(winner).resolves.toEqual({
      success: false,
      error: "provider failed",
    });
    await expect(loadSummaryMessages()).resolves.toEqual([]);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: true,
    });

    mockStreamText.mockReturnValueOnce({
      textStream: textStream(["Retried summary"]),
    });
    await expect(
      performCompaction(
        { sender: {} } as never,
        chatId,
        "/tmp/test-app",
        "third-request",
      ),
    ).resolves.toMatchObject({
      success: true,
      summary: "Retried summary",
    });
    await expect(loadSummaryMessages()).resolves.toHaveLength(1);
    await expect(loadChat()).resolves.toMatchObject({
      pendingCompaction: false,
    });
    expect(mockSafeSend).toHaveBeenCalledTimes(1);
  });
});
