import { useEffect, useMemo, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import {
  hydrateChatTabSessionAtom,
  persistChatTabSessionAtom,
  pruneClosedChatIdsAtom,
} from "@/atoms/chatAtoms";
import { ipc } from "@/ipc/types";
import { getActiveStoredChatTabs } from "@/window_infrastructure/chat_tab_session_storage";
import type { ChatSummary } from "@/lib/schemas";
import type { useSelectChat } from "@/hooks/useSelectChat";

export async function publishChatTabOwnership(): Promise<void> {
  await ipc.windowInfrastructure.setChatTabOwnership(getActiveStoredChatTabs());
}

/** Hydration must finish before any replayed transfer event may persist a session. */
export function useChatTabSession({
  chats,
  chatsById,
  loading,
  selectedChatId,
  pathname,
  selectChat,
  closedChatIds,
  recentViewedChatIds,
  sessionOpenedChatIds,
}: {
  chats: ChatSummary[];
  chatsById: Map<number, ChatSummary>;
  loading: boolean;
  selectedChatId: number | null;
  pathname: string;
  selectChat: ReturnType<typeof useSelectChat>["selectChat"];
  closedChatIds: Set<number>;
  recentViewedChatIds: number[];
  sessionOpenedChatIds: Set<number>;
}) {
  const hasHydratedTabSessionRef = useRef(false);
  const [hasHydratedTabSession, setHasHydratedTabSession] = useState(false);
  const hydrateChatTabSession = useSetAtom(hydrateChatTabSessionAtom);
  const persistChatTabSession = useSetAtom(persistChatTabSessionAtom);
  const pruneClosedChatIds = useSetAtom(pruneClosedChatIdsAtom);
  // Prune stale IDs from closedChatIds when the chat list changes
  const chatIdSet = useMemo(() => new Set(chats.map((c) => c.id)), [chats]);
  useEffect(() => {
    if (loading || hasHydratedTabSessionRef.current) {
      return;
    }

    hasHydratedTabSessionRef.current = true;
    const restoredSession = hydrateChatTabSession(chatIdSet);
    setHasHydratedTabSession(true);
    if (
      selectedChatId === null &&
      pathname === "/" &&
      restoredSession.selectedChatId !== null
    ) {
      const restoredChat = chatsById.get(restoredSession.selectedChatId);
      if (restoredChat) {
        selectChat({
          chatId: restoredChat.id,
          appId: restoredChat.appId,
          preserveTabOrder: true,
        });
      }
    }
  }, [
    chatIdSet,
    chatsById,
    hydrateChatTabSession,
    loading,
    pathname,
    selectedChatId,
    selectChat,
  ]);

  useEffect(() => {
    if (!hasHydratedTabSession) {
      return;
    }

    pruneClosedChatIds(chatIdSet);
  }, [chatIdSet, hasHydratedTabSession, pruneClosedChatIds]);

  useEffect(() => {
    if (!hasHydratedTabSession) {
      return;
    }

    persistChatTabSession();
    void publishChatTabOwnership().catch((error) =>
      console.error("Failed to publish chat tab ownership", error),
    );
  }, [
    closedChatIds,
    hasHydratedTabSession,
    persistChatTabSession,
    publishChatTabOwnership,
    recentViewedChatIds,
    selectedChatId,
    sessionOpenedChatIds,
  ]);

  return hasHydratedTabSession;
}
