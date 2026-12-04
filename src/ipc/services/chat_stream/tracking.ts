import type { ChatStreamInvocationRef } from "@/chat_stream/invocation";

import { type SafeSender } from "@/ipc/utils/safe_sender";

// PROTOCOL-GROUNDED REGION: tracking/completion abstraction. Keep in sync with
// src/chat_stream/host_transition.ts and src/chat_stream/main_actor.test.ts.
export interface TrackedStream {
  abortController: AbortController;
  sender: SafeSender;
  invocationRef?: ChatStreamInvocationRef;
  /** @deprecated Correlation used only by pre-InvocationRef renderers. */
  streamId?: number;
}

// Track active streams for cancellation together with the renderer correlation
// identity. Legacy callers may omit InvocationRef and/or use numeric streamId.
export const activeStreams = new Map<number, Set<TrackedStream>>();

export const admittedStreams = new Map<number, Set<TrackedStream>>();

export const admissionPendingStreams = new Set<AbortController>();

// How many chats are currently streaming a response. Used by the
// performance monitor to record activity alongside memory snapshots.
export function getActiveStreamCount(): number {
  return activeStreams.size;
}

// Resolves when a stream's handler has fully unwound (its `finally` block ran,
// so any in-flight tool/file writes have settled). `cancelStream` awaits this
// after aborting so callers like restore-to-message don't touch the working
// tree while a cancelled turn is still flushing partial file writes.
export const streamCompletions = new Map<number, Set<Promise<void>>>();

export function addTrackedValue<T>(
  trackedValues: Map<number, Set<T>>,
  chatId: number,
  value: T,
): void {
  const values = trackedValues.get(chatId) ?? new Set<T>();
  values.add(value);
  trackedValues.set(chatId, values);
}

export function removeTrackedValue<T>(
  trackedValues: Map<number, Set<T>>,
  chatId: number,
  value: T,
): void {
  const values = trackedValues.get(chatId);
  if (!values) {
    return;
  }
  values.delete(value);
  if (values.size === 0) {
    trackedValues.delete(chatId);
  }
}

export function markStreamAdmitted<T>(
  admitted: Map<number, Set<T>>,
  chatId: number,
  stream: T,
): number | null {
  const isNewConcurrentChat = !admitted.has(chatId);
  addTrackedValue(admitted, chatId, stream);
  return isNewConcurrentChat && admitted.size > 1 ? admitted.size : null;
}

// Track partial responses by invocation so concurrent streams for one chat do
// not overwrite the content persisted into each assistant placeholder.
export const partialResponses = new Map<AbortController, string>();

export function setPartialResponseForStream(
  controller: AbortController,
  response: string,
): void {
  partialResponses.set(controller, response);
}

export function takePartialResponseForStream(
  controller: AbortController,
): string {
  const response = partialResponses.get(controller) ?? "";
  partialResponses.delete(controller);
  return response;
}
