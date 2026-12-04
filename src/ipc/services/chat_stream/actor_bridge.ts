import { type IpcMainInvokeEvent, type WebContents } from "electron";

import { ChatStreamParamsSchema } from "@/ipc/types/chat";

import { registerTrustedIpcHandler } from "@/ipc/handlers/trusted_handle";

import type { ChatStreamParams } from "@/ipc/types";
import type { ChatStreamInvocationRef } from "@/chat_stream/invocation";
import type { SerializableChatTurnIntent } from "@/chat_stream/transport";
import type {
  ChatStreamEndPayload,
  ChatStreamErrorPayload,
} from "@/chat_stream/protocol";

export interface ChatStreamExecutionObserver {
  intent: SerializableChatTurnIntent;
  sessionQueued: boolean;
  onAccepted?(acceptedMessageId: number): void;
  onEnd?(response: ChatStreamEndPayload): void;
  onError?(error: ChatStreamErrorPayload): void;
}

export type InternalChatStreamHandler = (
  event: IpcMainInvokeEvent,
  request: ChatStreamParams,
) => Promise<number | "error" | undefined>;

export let internalChatStreamHandler: InternalChatStreamHandler | undefined;

export function settleUnobservedChatStreamResult(
  request: ChatStreamParams,
  result: number | "error",
  observer: ChatStreamExecutionObserver,
  wasCancelled = false,
): void {
  if (wasCancelled) {
    observer.onEnd?.({
      chatId: request.chatId,
      invocationRef: request.invocationRef,
      streamId: request.streamId,
      updatedFiles: false,
      wasCancelled: true,
    });
    return;
  }
  if (result === "error") {
    observer.onError?.({
      chatId: request.chatId,
      invocationRef: request.invocationRef,
      streamId: request.streamId,
      error: "Chat stream ended without reporting a terminal error",
    });
    return;
  }
  observer.onEnd?.({
    chatId: request.chatId,
    invocationRef: request.invocationRef,
    streamId: request.streamId,
    updatedFiles: false,
  });
}

export function createObservedChatStreamSender(
  sender: WebContents,
  observeTerminal: (channel: string, payload: unknown) => void,
): WebContents {
  const targetIsUnavailable = (): boolean => {
    if (sender.isDestroyed()) return true;
    const senderWithCrashState = sender as WebContents & {
      isCrashed?: () => boolean;
    };
    return senderWithCrashState.isCrashed?.() ?? false;
  };
  return new Proxy(sender, {
    get(target, property, receiver) {
      if (property === "id" && targetIsUnavailable()) {
        // High-volume routing treats non-integer endpoints as non-producers.
        // This prevents a real webContents that closed after route selection
        // from being re-registered through this observation proxy.
        return Number.NaN;
      }
      // `safeSend` must reach the proxy's `send` trap even if the presentation
      // endpoint disappeared. Actor completion is independent of renderer
      // delivery; the trap below separately checks whether delivery is safe.
      if (property === "isDestroyed" || property === "isCrashed") {
        return () => false;
      }
      if (property === "send") {
        return (channel: string, payload: unknown) => {
          observeTerminal(channel, payload);
          if (targetIsUnavailable()) return;
          try {
            target.send(channel, payload);
          } catch {
            // Presentation delivery is best effort. The observer above is the
            // main-owned lifecycle authority and has already been notified.
          }
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * Compatibility seam for the in-process Vitest harness. Production renderers
 * must dispatch through the remote chat actor and never receive this endpoint.
 */
export function registerLegacyChatStreamTestHandler(): void {
  if (!process.env.VITEST) {
    throw new Error("Legacy chat stream IPC is test-only");
  }
  registerTrustedIpcHandler("chat:stream", async (event, request) => {
    if (!internalChatStreamHandler) {
      throw new Error("Chat stream handlers have not been registered");
    }
    return internalChatStreamHandler(
      event,
      ChatStreamParamsSchema.parse(request),
    );
  });
}

export async function executeChatStreamFromActor(
  sender: WebContents,
  request: ChatStreamParams,
  observer: ChatStreamExecutionObserver,
): Promise<number | "error"> {
  if (!internalChatStreamHandler) {
    throw new Error("Chat stream handlers have not been registered");
  }
  if (
    request.invocationRef &&
    takePendingActorStreamCancellation(request.invocationRef)
  ) {
    return request.chatId;
  }
  executionObservers.set(
    request.intentId ?? request.invocationRef?.operationId ?? "",
    observer,
  );
  let terminalObserved = false;
  let deferredCancellation: ChatStreamEndPayload | undefined;
  const observeTerminal = (channel: string, payload: unknown) => {
    if (terminalObserved) return;
    if (channel === "chat:response:end") {
      terminalObserved = true;
      const response = payload as ChatStreamEndPayload;
      if (response.wasCancelled) {
        // Cancellation is announced to renderers before the handler has
        // finished persisting its partial response. Keep actor authority
        // pending until the handler unwinds so its completion snapshot only
        // becomes observable after the cancellation notice is durable.
        deferredCancellation = response;
      } else {
        observer.onEnd?.(response);
      }
    } else if (channel === "chat:response:error") {
      terminalObserved = true;
      observer.onError?.(payload as ChatStreamErrorPayload);
    }
  };
  const observedSender = createObservedChatStreamSender(
    sender,
    observeTerminal,
  );
  try {
    const result =
      (await internalChatStreamHandler(
        { sender: observedSender } as IpcMainInvokeEvent,
        request,
      )) ?? "error";
    if (deferredCancellation) {
      observer.onEnd?.(deferredCancellation);
    } else if (!terminalObserved) {
      const wasCancelled = request.invocationRef
        ? cancelledActorInvocations.delete(request.invocationRef.operationId)
        : false;
      settleUnobservedChatStreamResult(request, result, observer, wasCancelled);
    }
    return result;
  } finally {
    if (request.invocationRef) {
      cancelledActorInvocations.delete(request.invocationRef.operationId);
    }
    executionObservers.delete(
      request.intentId ?? request.invocationRef?.operationId ?? "",
    );
  }
}

export const executionObservers = new Map<
  string,
  ChatStreamExecutionObserver
>();

export const cancelledActorInvocations = new Set<string>();

export const pendingActorStreamCancellations = new Set<string>();

export function markPendingActorStreamCancellation(
  invocationRef: ChatStreamInvocationRef,
): void {
  pendingActorStreamCancellations.add(invocationRef.operationId);
}

export function takePendingActorStreamCancellation(
  invocationRef: ChatStreamInvocationRef,
): boolean {
  return pendingActorStreamCancellations.delete(invocationRef.operationId);
}

export function clearPendingActorStreamCancellation(
  invocationRef: ChatStreamInvocationRef,
): void {
  pendingActorStreamCancellations.delete(invocationRef.operationId);
}

export function executionObserver(
  request: ChatStreamParams,
): ChatStreamExecutionObserver | undefined {
  return executionObservers.get(
    request.intentId ?? request.invocationRef?.operationId ?? "",
  );
}
export function setChatStreamRequestHandler(
  handler: InternalChatStreamHandler,
): void {
  internalChatStreamHandler = handler;
}
