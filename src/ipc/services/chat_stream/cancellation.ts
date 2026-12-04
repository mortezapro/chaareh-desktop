import { db } from "@/db";
import { chats } from "@/db/schema";

import { and, eq } from "drizzle-orm";

import type { ChatStreamInvocationRef } from "@/chat_stream/invocation";

import type {
  ChatStreamEndPayload,
  ChatStreamTransportEndPayload,
} from "@/chat_stream/protocol";

import log from "electron-log";

import { clearPendingLocalAgentInputsForChat } from "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler";

import { safeSend, type SafeSender } from "@/ipc/utils/safe_sender";

import { inArray } from "drizzle-orm";

import {
  cancelledActorInvocations,
  markPendingActorStreamCancellation,
} from "./actor_bridge";
import {
  activeStreams,
  admissionPendingStreams,
  streamCompletions,
} from "./tracking";

const logger = log.scope("chat_stream_handlers");
// PROTOCOL-GROUNDED REGION: cancellation selection, early terminals, and
// unwind waiting. Keep in sync with src/chat_stream/host_transition.ts.
export async function cancelTrackedStreams(
  chatIds: number[],
  sender: SafeSender | undefined,
): Promise<boolean> {
  const trackedStreams = chatIds
    .map((chatId) => ({
      chatId,
      streams: [...(activeStreams.get(chatId) ?? [])],
      completions: [...(streamCompletions.get(chatId) ?? [])],
    }))
    .filter(
      ({ streams, completions }) =>
        streams.length > 0 || completions.length > 0,
    );

  if (trackedStreams.length === 0) {
    return false;
  }

  // Resolve consent prompts before awaiting completion. A stream parked on a
  // consent prompt cannot unwind until that prompt is resolved.
  for (const { chatId, streams } of trackedStreams) {
    streams.forEach(({ abortController }) => abortController.abort());
    clearPendingLocalAgentInputsForChat(chatId);
    logger.log(`Aborted ${streams.length} stream(s) for chat ${chatId}`);
  }

  // Notify the renderer that the stream ended as soon as it is aborted, before
  // awaiting the handler's completion. The renderer's chat stream machine
  // finalizes (clearing the `isStreaming` projection) off these events, so
  // delaying them until after the handler fully unwinds leaves a window where
  // a message the user submits (or a queue the user resumes) right after
  // pressing Stop is treated as still-streaming — it stays queued instead of
  // dispatching immediately. Callers that need writes to have settled
  // (restore/delete) still await the completions below; only the renderer
  // notification moves earlier, matching the pre-cancellation-refactor timing.
  // A new stream the renderer starts for a chat under an active restore barrier
  // simply waits at admission, so notifying early stays safe.
  for (const { chatId, streams } of trackedStreams) {
    const correlations =
      streams.length > 0
        ? streams.map(({ invocationRef, streamId, sender: streamSender }) => ({
            invocationRef,
            streamId,
            sender: streamSender,
          }))
        : [{ invocationRef: undefined, streamId: undefined, sender }];
    for (const {
      invocationRef,
      streamId,
      sender: streamSender,
    } of correlations) {
      if (invocationRef) {
        cancelledActorInvocations.add(invocationRef.operationId);
      }
      const targetSender = streamSender ?? sender;
      if (targetSender) {
        safeSend(targetSender, "chat:response:end", {
          chatId,
          invocationRef,
          streamId,
          updatedFiles: false,
          wasCancelled: true,
        } satisfies ChatStreamEndPayload);
      }
    }
    const terminalSenders = new Set(
      streams.map(({ sender: streamSender }) => streamSender),
    );
    if (terminalSenders.size === 0 && sender) terminalSenders.add(sender);
    for (const terminalSender of terminalSenders) {
      safeSend(terminalSender, "chat:stream:end", {
        chatId,
      } satisfies ChatStreamTransportEndPayload);
    }
  }

  await Promise.all(
    trackedStreams.flatMap(({ completions }) =>
      completions.map((completion) => completion.catch(() => {})),
    ),
  );

  return true;
}

/**
 * Abort and drain every tracked stream, including streams still waiting for
 * admission. Process/test teardown cannot safely close shared databases,
 * servers, or temp roots while either class of handler is alive.
 */
export async function cancelAllActiveStreams(
  sender?: SafeSender,
): Promise<boolean> {
  return cancelTrackedStreams(
    [...new Set([...activeStreams.keys(), ...streamCompletions.keys()])],
    sender,
  );
}

/**
 * Abort an in-flight stream for a single chat and wait until its handler has
 * stopped writing. Deletion handlers call this before taking the app lock (and
 * before deleting rows) so an in-flight generation can't re-insert messages
 * into a chat that was just cleared or removed. Like
 * {@link cancelActiveStreamsForApp}, it must run outside the app lock: the
 * aborted handler can take the same lock for its own writes, so awaiting its
 * completion while holding the lock would deadlock.
 */
export async function cancelActiveStreamsForChat(
  chatId: number,
  sender: SafeSender | undefined,
  pendingInvocationRef?: ChatStreamInvocationRef,
): Promise<boolean> {
  if (
    pendingInvocationRef &&
    (activeStreams.get(chatId)?.size ?? 0) === 0 &&
    (streamCompletions.get(chatId)?.size ?? 0) === 0
  ) {
    markPendingActorStreamCancellation(pendingInvocationRef);
    return true;
  }
  return cancelTrackedStreams([chatId], sender);
}

/**
 * Abort every in-flight stream whose chat belongs to an app and wait until all
 * of their handlers have stopped writing. Version handlers call this before
 * taking the app lock so cancellation cannot deadlock behind a stream write.
 */
export async function cancelActiveStreamsForApp(
  appId: number,
  sender?: SafeSender,
): Promise<boolean> {
  const inFlightChatIds = [
    ...new Set([...activeStreams.keys(), ...streamCompletions.keys()]),
  ].filter((chatId) =>
    [...(activeStreams.get(chatId) ?? [])].some(
      ({ abortController }) => !admissionPendingStreams.has(abortController),
    ),
  );
  if (inFlightChatIds.length === 0) {
    return false;
  }

  const appChats = await db.query.chats.findMany({
    columns: { id: true },
    where: and(eq(chats.appId, appId), inArray(chats.id, inFlightChatIds)),
  });

  return cancelTrackedStreams(
    appChats.map(({ id }) => id),
    sender,
  );
}

/** Read-only active-stream probe used while an app-wide admission block is held. */
export async function hasActiveStreamsForApp(appId: number): Promise<boolean> {
  const inFlightChatIds = [
    ...new Set([...activeStreams.keys(), ...streamCompletions.keys()]),
  ].filter(
    (chatId) =>
      (activeStreams.get(chatId)?.size ?? 0) > 0 ||
      (streamCompletions.get(chatId)?.size ?? 0) > 0,
  );
  if (inFlightChatIds.length === 0) return false;
  const matchingChat = await db.query.chats.findFirst({
    columns: { id: true },
    where: and(eq(chats.appId, appId), inArray(chats.id, inFlightChatIds)),
  });
  return matchingChat !== undefined;
}
