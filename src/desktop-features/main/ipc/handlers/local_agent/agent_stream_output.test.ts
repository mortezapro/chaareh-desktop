import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcMainInvokeEvent } from "electron";
import { sendResponseChunk } from "./agent_stream_output";
import { sendChatChunk } from "@/ipc/utils/high_volume_delivery";

vi.mock("@/ipc/utils/high_volume_delivery", () => ({ sendChatChunk: vi.fn() }));

describe("local agent renderer stream protocol", () => {
  beforeEach(() => vi.clearAllMocks());

  function fixture() {
    const event = { sender: {} } as IpcMainInvokeEvent;
    const chat = {
      messages: [
        {
          id: 1,
          role: "user",
          content: "request",
          aiMessagesJson: { secret: "model-only history" },
        },
        { id: 2, role: "assistant", content: "summary" },
        { id: 10, role: "assistant", content: "" },
      ],
    };
    const baseline = { value: "" };
    const send = (content: string, full = false) =>
      sendResponseChunk(
        event,
        7,
        undefined,
        42,
        chat,
        content,
        10,
        new Set([2]),
        full,
        baseline,
      );
    return { send, baseline, chat };
  }

  it("updates the patch baseline after a full refresh and appends from that exact offset", () => {
    const { send, baseline } = fixture();
    send("prefix", true);
    send("prefix tail");
    expect(baseline.value).toBe("prefix tail");
    expect(vi.mocked(sendChatChunk).mock.calls[1][1]).toMatchObject({
      chatId: 7,
      streamId: 42,
      streamingMessageId: 10,
      streamingPatch: { offset: 6, content: " tail" },
    });
  });

  it("replaces rewritten content with full messages before resuming incremental output", () => {
    const { send } = fixture();
    send("old prefix", true);
    send("new");
    expect(vi.mocked(sendChatChunk).mock.calls[1][1]).toMatchObject({
      messages: [{ id: 1 }, { id: 10, content: "new" }],
    });
    expect(vi.mocked(sendChatChunk).mock.calls[1][1]).not.toHaveProperty(
      "streamingPatch",
    );
    send("new tail");
    expect(vi.mocked(sendChatChunk).mock.calls[2][1]).toMatchObject({
      streamingPatch: { offset: 3, content: " tail" },
    });
  });

  it("omits hidden summaries and AI-only history without mutating database rows", () => {
    const { send, chat } = fixture();
    send("visible", true);
    const payload = vi.mocked(sendChatChunk).mock.calls[0][1];
    expect(payload.messages?.map(({ id }) => id)).toEqual([1, 10]);
    expect(JSON.stringify(payload)).not.toContain("model-only history");
    expect(chat.messages[2].content).toBe("");
  });

  it("does not emit duplicate patches when the response has not changed", () => {
    const { send } = fixture();
    send("same");
    send("same");
    expect(sendChatChunk).toHaveBeenCalledOnce();
  });
});
