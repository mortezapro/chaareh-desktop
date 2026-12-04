import type { IpcMainInvokeEvent } from "electron";
import type { ChatStreamParams } from "@/ipc/types";
import { sendChatChunk } from "@/ipc/utils/high_volume_delivery";
import { computeStreamingPatch } from "@/ipc/utils/stream_text_utils";
import {
  toRendererMessage,
  type RendererMessageRow,
} from "@/ipc/utils/renderer_chat_message";

export function sendResponseChunk(
  event: IpcMainInvokeEvent,
  chatId: number,
  invocationRef: ChatStreamParams["invocationRef"],
  streamId: number | undefined,
  chat: any,
  fullResponse: string,
  placeholderMessageId: number,
  hiddenMessageIds: Set<number> | undefined,
  /** When true, sends the full messages array instead of an incremental update */
  sendFullMessages: boolean | undefined,
  /** Mutable ref tracking the renderer's last seen placeholder content. */
  lastSentRef: { value: string },
) {
  if (sendFullMessages) {
    const currentMessages = (chat.messages as RendererMessageRow[])
      .filter((message) => !hiddenMessageIds?.has(message.id))
      .map(toRendererMessage);
    const placeholderMsg = currentMessages.find(
      (m) => m.id === placeholderMessageId,
    );
    if (placeholderMsg) {
      placeholderMsg.content = fullResponse;
    }
    sendChatChunk(event.sender, {
      chatId,
      invocationRef,
      streamId,
      messages: currentMessages,
    });
    // Renderer's placeholder content now matches fullResponse — keep the
    // tail-diff baseline in sync so the next streaming patch is correct.
    lastSentRef.value = fullResponse;
  } else {
    const oldLen = lastSentRef.value.length;
    const patch = computeStreamingPatch(fullResponse, lastSentRef.value);
    if (!patch) {
      return;
    }
    // Streaming patches are reserved for true append-only tail growth
    // (offset === oldLen). When offset < oldLen the new content diverges
    // inside the prior tail; applying the patch on the renderer would
    // cleanly shrink visible content with no mismatch, briefly vanishing
    // the response. Escalate to a fullMessages send so the renderer
    // authoritatively replaces content.
    if (patch.offset < oldLen) {
      sendResponseChunk(
        event,
        chatId,
        invocationRef,
        streamId,
        chat,
        fullResponse,
        placeholderMessageId,
        hiddenMessageIds,
        true,
        lastSentRef,
      );
      return;
    }
    lastSentRef.value = fullResponse;
    sendChatChunk(event.sender, {
      chatId,
      invocationRef,
      streamId,
      streamingMessageId: placeholderMessageId,
      streamingPatch: patch,
    });
  }
}
