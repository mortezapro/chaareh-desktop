import { db } from "@/db";
import { chats } from "@/db/schema";
import { eq } from "drizzle-orm";
export function loadStreamChat(chatId: number) {
  return db.query.chats.findFirst({
    where: eq(chats.id, chatId),
    with: {
      messages: {
        orderBy: (messages, { asc }) => [
          asc(messages.createdAt),
          asc(messages.id),
        ],
      },
      app: true, // Include app information
    },
  });
}
export type StreamChat = NonNullable<
  Awaited<ReturnType<typeof loadStreamChat>>
>;
