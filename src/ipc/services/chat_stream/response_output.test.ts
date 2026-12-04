import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendChatChunk } from "@/window_infrastructure/main/production_high_volume";
import { createStreamResponseUpdater } from "./response_output";
import { takePartialResponseForStream } from "./tracking";

vi.mock("@/db", () => ({
  db: {
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(async () => {}) })),
    })),
  },
}));
vi.mock("@/window_infrastructure/main/production_high_volume", () => ({
  sendChatChunk: vi.fn(),
}));

function fixture(chatId: number) {
  type Input = Parameters<typeof createStreamResponseUpdater>[0];
  const controller = new AbortController();
  const invocationRef = {
    kind: "chat-stream" as const,
    entityKey: chatId,
    operationId: `operation-${chatId}`,
  };
  const update = createStreamResponseUpdater({
    event: { sender: {} } as Input["event"],
    req: { chatId, prompt: "test", invocationRef },
    abortController: controller,
    placeholderAssistantMessage: {
      id: chatId * 10,
    } as Input["placeholderAssistantMessage"],
  });
  return { controller, invocationRef, update };
}

describe("chat stream response updater", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps concurrent patch baselines, cancellation content, and correlations independent", async () => {
    const first = fixture(1),
      second = fixture(2);
    await first.update({ fullResponse: "first" });
    await second.update({ fullResponse: "second" });
    await first.update({ fullResponse: "first tail" });
    expect(vi.mocked(sendChatChunk).mock.calls[2][1]).toMatchObject({
      chatId: 1,
      invocationRef: first.invocationRef,
      streamingMessageId: 10,
      streamingPatch: { offset: 5, content: " tail" },
    });
    expect(takePartialResponseForStream(first.controller)).toBe("first tail");
    expect(takePartialResponseForStream(second.controller)).toBe("second");
  });

  it("uses the rewritten content as the next patch baseline and suppresses duplicate chunks", async () => {
    const { update, controller } = fixture(3);
    await update({ fullResponse: "prefix" });
    await update({ fullResponse: "preX" });
    await update({ fullResponse: "preX tail" });
    await update({ fullResponse: "preX tail" });
    expect(sendChatChunk).toHaveBeenCalledTimes(3);
    expect(vi.mocked(sendChatChunk).mock.calls[1][1]).toMatchObject({
      streamingPatch: { offset: 3, content: "X" },
    });
    expect(vi.mocked(sendChatChunk).mock.calls[2][1]).toMatchObject({
      streamingPatch: { offset: 4, content: " tail" },
    });
    expect(takePartialResponseForStream(controller)).toBe("preX tail");
  });
});
