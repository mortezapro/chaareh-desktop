import { IpcMainInvokeEvent } from "electron";

import log from "electron-log";
import { db } from "@/db";
import { chats, messages } from "@/db/schema";
import { eq } from "drizzle-orm";

import { broadcastToRegisteredWindows } from "@/ipc/utils/window_broadcast";

import { type Todo } from "./tools/types";

import { deleteTodos, saveTodos } from "./todo_persistence";

const logger = log.scope("local_agent_handler");
export function loadLocalAgentChat(chatId: number) {
  return db.query.chats.findFirst({
    where: eq(chats.id, chatId),
    with: {
      messages: {
        orderBy: (messages, { asc }) => [
          asc(messages.createdAt),
          asc(messages.id),
        ],
      },
      app: true,
    },
  });
}
type LoadedChat = NonNullable<Awaited<ReturnType<typeof loadLocalAgentChat>>>;
export type LocalAgentChat = LoadedChat & {
  app: NonNullable<LoadedChat["app"]>;
};
/**
 * Roll back a chat's todos to its pre-turn state when its turn is cancelled.
 *
 * Only the todos created or changed by the cancelled response should be
 * discarded — todos persisted by an earlier successful turn must survive so a
 * cancelled follow-up (or a read-only turn) doesn't silently lose outstanding
 * work. We therefore restore the `priorTodos` snapshot captured at turn start:
 * if it is empty (no todos existed before this turn) we delete the file, and
 * otherwise we rewrite it with the snapshot. Either way the renderer is sent the
 * restored list so its UI matches disk.
 */
export async function clearTodosOnCancel(
  event: IpcMainInvokeEvent,
  appPath: string,
  chatId: number,
  priorTodos: Todo[],
): Promise<void> {
  if (priorTodos.length > 0) {
    await saveTodos(appPath, chatId, priorTodos);
  } else {
    await deleteTodos(appPath, chatId);
  }
  broadcastToRegisteredWindows(event.sender, "agent-tool:todos-update", {
    chatId,
    todos: priorTodos,
  });
}

export async function updateResponseInDb(messageId: number, content: string) {
  await db
    .update(messages)
    .set({ content })
    .where(eq(messages.id, messageId))
    .catch((err) => logger.error("Failed to update message", err));
}
