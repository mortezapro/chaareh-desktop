import {
  useChatTabSession,
  publishChatTabOwnership,
} from "./tabs/useChatTabSession";
import type { DragEvent } from "react";
import { ChatTabsView } from "./tabs/ChatTabsView";
import { beginChatTabDrag } from "./tabs/beginChatTabDrag";
import { useChatTabPresentation } from "./tabs/useChatTabPresentation";
import { useChatTabTransfers } from "./tabs/useChatTabTransfers";
import {
  DEFAULT_UNMEASURED_VISIBLE_TABS,
  MAX_OVERFLOW_MENU_ITEMS,
} from "./tabs/constants";
import {
  getOrderedRecentChatIds,
  getVisibleTabCapacity,
  applySelectionToOrderedChatIds,
  reorderVisibleChatIds,
  partitionChatsByVisibleCount,
  groupChatIdsByApp,
  addFinishedChatNotification,
  shouldSkipChatSelection,
  getFallbackChatIdAfterClose,
  shouldPrepareCrossWindowTransfer,
  isSameIdOrder,
} from "./tabs/helpers";
export {
  shouldRestorePriorNavigationAfterAdoption,
  restoreOrderedIdAfterRollback,
  getOrderedRecentChatIds,
  addFinishedChatNotification,
  getVisibleTabCapacity,
  applySelectionToOrderedChatIds,
  reorderVisibleChatIds,
  shouldPrepareCrossWindowTransfer,
  shouldSkipChatSelection,
  shouldCapturePresentationBeforeNavigation,
  matchesPreNavigationPresentationCapture,
  consumePreNavigationPresentationCapture,
  shouldRemoveTransferredChatFromRenderer,
  partitionChatsByVisibleCount,
  groupChatIdsByApp,
  getFallbackChatIdAfterClose,
} from "./tabs/helpers";
export {
  restoreLocalStorageSnapshot,
  restoreMessagesScrollTop,
} from "./tabs/browser";
export type { PreNavigationPresentationCapture } from "./tabs/helpers";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";

import { useTranslation } from "react-i18next";
import type { ChatSummary } from "@/lib/schemas";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useChats } from "@/hooks/useChats";
import { useLoadApps } from "@/hooks/useLoadApps";
import { useSelectChat } from "@/hooks/useSelectChat";
import { useIsMac } from "@/hooks/useChatModeToggle";
import {
  recentViewedChatIdsAtom,
  selectedChatIdAtom,
  setRecentViewedChatIdsAtom,
  pushRecentViewedChatIdAtom,
  closedChatIdsAtom,
  sessionOpenedChatIdsAtom,
  closeMultipleTabsAtom,
  persistChatTabSessionAtom,
  groupTabsByAppAtom,
  type ClosedTabRecord,
  ensureRecentViewedChatIdAtom,
} from "@/atoms/chatAtoms";

import { ipc } from "@/ipc/types";
import { usePreviewIframeManager } from "@/preview_iframe/PreviewIframeProvider";
import { showError } from "@/lib/toast";
import { useSettings } from "@/hooks/useSettings";
import { useReopenClosedTab } from "@/hooks/useReopenClosedTab";
import { useStreamFinished } from "@/chat_stream/ChatStreamProvider";

import { chatNavigationEvents } from "@/app_wiring/early_renderer_events";

interface ChatTabsProps {
  selectedChatId: number | null;
}

export function ChatTabs({ selectedChatId }: ChatTabsProps) {
  const { t } = useTranslation("chat");
  const { chats, loading } = useChats(null);
  const { apps } = useLoadApps();
  const { settings } = useSettings();
  const enableMultiWindow = !!settings?.enableMultiWindow;
  const store = useStore();
  const previewIframeManager = usePreviewIframeManager();
  const recentViewedChatIds = useAtomValue(recentViewedChatIdsAtom);
  const closedChatIds = useAtomValue(closedChatIdsAtom);
  const sessionOpenedChatIds = useAtomValue(sessionOpenedChatIdsAtom);
  const groupTabsByApp = useAtomValue(groupTabsByAppAtom);
  const setGroupTabsByApp = useSetAtom(groupTabsByAppAtom);
  const setRecentViewedChatIds = useSetAtom(setRecentViewedChatIdsAtom);
  const pushRecentViewedChatId = useSetAtom(pushRecentViewedChatIdAtom);
  const closeMultipleTabs = useSetAtom(closeMultipleTabsAtom);
  const setSelectedChatId = useSetAtom(selectedChatIdAtom);
  const { reopenClosedTab, hasClosedTabs, lastClosedTab } =
    useReopenClosedTab();
  const { selectChat } = useSelectChat();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const locationHref = useRouterState({
    select: (state) => state.location.href,
  });
  const isMac = useIsMac();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [draggingChatId, setDraggingChatId] = useState<number | null>(null);
  const [notifiedChatIds, setNotifiedChatIds] = useState<Set<number>>(
    new Set(),
  );
  const chatsById = useMemo(
    () => new Map(chats.map((chat) => [chat.id, chat])),
    [chats],
  );
  const presentation = useChatTabPresentation({
    selectedChatId,
    store,
    previewIframeManager,
    pathname,
    router,
    chatsById,
  });
  const {
    scrollRestoreGenerationRef,
    presentationByChatIdRef,
    presentedChatIdRef,
    preNavigationPresentationCaptureRef,
    neutralPresentation,
    capturePresentation,
    restorePresentation,
  } = presentation;

  const hasHydratedTabSession = useChatTabSession({
    chats,
    chatsById,
    loading,
    selectedChatId,
    pathname,
    selectChat,
    closedChatIds,
    recentViewedChatIds,
    sessionOpenedChatIds,
  });

  const appById = useMemo(
    () => new Map(apps.map((app) => [app.id, app])),
    [apps],
  );

  const orderedChatIds = useMemo(() => {
    const base = getOrderedRecentChatIds(
      recentViewedChatIds,
      chats,
      closedChatIds,
      sessionOpenedChatIds,
    );
    // When grouping is enabled, re-bucket by app on every render so newly
    // opened chats automatically join their app's existing group.
    return groupTabsByApp ? groupChatIdsByApp(base, chatsById) : base;
  }, [
    recentViewedChatIds,
    chats,
    closedChatIds,
    sessionOpenedChatIds,
    groupTabsByApp,
    chatsById,
  ]);

  const orderedChats = useMemo(
    () =>
      orderedChatIds
        .map((chatId) => chatsById.get(chatId))
        .filter((chat): chat is ChatSummary => chat !== undefined),
    [orderedChatIds, chatsById],
  );

  const adoptCrossWindowTab = useChatTabTransfers({
    hasHydratedTabSession,
    orderedChatIds,
    presentation,
    store,
    chatsById,
    locationHref,
    pathname,
    router,
    navigate,
    previewIframeManager,
    selectChat,
    publishChatTabOwnership,
  });

  const visibleTabCapacity = useMemo(
    () => getVisibleTabCapacity(containerWidth, orderedChats.length),
    [containerWidth, orderedChats.length],
  );

  const visibleTabCount =
    visibleTabCapacity > 0
      ? visibleTabCapacity
      : Math.min(orderedChats.length, DEFAULT_UNMEASURED_VISIBLE_TABS);

  const { visibleTabs, overflowTabs } = useMemo(
    () => partitionChatsByVisibleCount(orderedChats, visibleTabCount),
    [orderedChats, visibleTabCount],
  );
  const overflowTabsForMenu = useMemo(
    () => overflowTabs.slice(0, MAX_OVERFLOW_MENU_ITEMS),
    [overflowTabs],
  );

  // Re-run when orderedChats becomes non-empty so the ResizeObserver attaches
  // after the container div renders (it returns null when there are no chats).
  const hasChats = orderedChats.length > 0;
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    const updateWidth = () => {
      const measuredWidth =
        node.getBoundingClientRect().width ||
        node.clientWidth ||
        node.parentElement?.getBoundingClientRect().width ||
        node.parentElement?.clientWidth ||
        0;
      setContainerWidth(measuredWidth);
    };

    // Measure once on next frame to avoid early 0-width reads during mount/layout.
    const frameId = window.requestAnimationFrame(updateWidth);
    updateWidth();

    const observer = new ResizeObserver(() => {
      updateWidth();
    });
    observer.observe(node);

    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, [hasChats]);

  useStreamFinished(({ chatId }) => {
    setNotifiedChatIds((current) =>
      addFinishedChatNotification(current, chatId, selectedChatId),
    );
  });

  // Clear notification for the currently viewed tab.
  useEffect(() => {
    if (selectedChatId === null) return;
    setNotifiedChatIds((current) => {
      if (!current.has(selectedChatId)) return current;
      const next = new Set(current);
      next.delete(selectedChatId);
      return next;
    });
  }, [selectedChatId]);

  const clearNotification = useCallback((chatId: number) => {
    setNotifiedChatIds((prev) => {
      if (!prev.has(chatId)) return prev;
      const next = new Set(prev);
      next.delete(chatId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (
      selectedChatId === null ||
      !chatsById.has(selectedChatId) ||
      containerWidth <= 0
    ) {
      return;
    }

    // If the selected chat was previously closed, re-open it as a tab.
    // This prevents an infinite loop where applySelectionToOrderedChatIds
    // would try to insert an ID that getOrderedRecentChatIds filters out.
    if (closedChatIds.has(selectedChatId)) {
      pushRecentViewedChatId(selectedChatId);
      return;
    }

    const nextIds = applySelectionToOrderedChatIds(
      orderedChatIds,
      selectedChatId,
      visibleTabCount,
    );

    if (!isSameIdOrder(orderedChatIds, nextIds)) {
      setRecentViewedChatIds(nextIds);
    }
  }, [
    chatsById,
    closedChatIds,
    containerWidth,
    orderedChatIds,
    pushRecentViewedChatId,
    selectedChatId,
    setRecentViewedChatIds,
    visibleTabCount,
  ]);

  const selectChatWithPresentation = useCallback(
    (chatId: number, appId: number) => {
      clearNotification(chatId);
      if (shouldSkipChatSelection(selectedChatId, chatId, pathname)) return;

      if (selectedChatId !== null) {
        const selectedChat = chatsById.get(selectedChatId);
        if (selectedChat && pathname === "/chat") {
          presentationByChatIdRef.current.set(
            selectedChat.id,
            capturePresentation(selectedChat.id, selectedChat.appId),
          );
        } else {
          preNavigationPresentationCaptureRef.current = {
            fromChatId: selectedChatId,
            toChatId: chatId,
          };
        }
      }
      store.set(ensureRecentViewedChatIdAtom, chatId);
      selectChat({
        chatId,
        appId,
        preserveTabOrder: true,
      });
      const presentation =
        presentationByChatIdRef.current.get(chatId) ??
        neutralPresentation(chatId);
      restorePresentation(presentation, appId, { chatId });
      presentedChatIdRef.current = chatId;
      store.set(persistChatTabSessionAtom);
    },
    [
      capturePresentation,
      chatsById,
      clearNotification,
      neutralPresentation,
      pathname,
      restorePresentation,
      selectChat,
      selectedChatId,
      store,
    ],
  );

  const handleTabClick = (chat: ChatSummary, fromOverflow = false) => {
    if (fromOverflow) {
      const nextIds = applySelectionToOrderedChatIds(
        orderedChatIds,
        chat.id,
        visibleTabCount,
      );
      if (!isSameIdOrder(orderedChatIds, nextIds)) {
        setRecentViewedChatIds(nextIds);
      }
    }

    selectChatWithPresentation(chat.id, chat.appId);
  };

  useEffect(() => {
    if (!hasHydratedTabSession) return;
    return chatNavigationEvents.subscribe(({ chatId, appId }) => {
      selectChatWithPresentation(chatId, appId);
    });
  }, [hasHydratedTabSession, selectChatWithPresentation]);

  const handleCloseTab = (chatId: number) => {
    const fallbackChatId = getFallbackChatIdAfterClose(orderedChats, chatId);
    closeTabsAndClearNotifications([chatId], fallbackChatId ?? undefined);

    if (fallbackChatId === null && selectedChatId === chatId) {
      scrollRestoreGenerationRef.current += 1;
      setSelectedChatId(null);
      presentedChatIdRef.current = null;
      navigate({ to: "/" });
    }
  };

  // Helper to close multiple tabs and optionally switch to a fallback
  const closeTabsAndClearNotifications = useCallback(
    (idsToClose: number[], fallbackChatId?: number) => {
      if (idsToClose.length === 0) return;

      for (const id of idsToClose) {
        clearNotification(id);
      }

      const records: ClosedTabRecord[] = idsToClose
        .map((id) => {
          const chat = chatsById.get(id);
          return chat
            ? { chatId: chat.id, appId: chat.appId, title: chat.title }
            : null;
        })
        .filter((record): record is ClosedTabRecord => record !== null);

      closeMultipleTabs(records);

      // Switch to fallback when a fallback is provided and either there is
      // no selected chat (null) or the currently selected chat is being closed.
      if (
        fallbackChatId !== undefined &&
        (selectedChatId === null || idsToClose.includes(selectedChatId ?? -1))
      ) {
        const fallbackTab = chatsById.get(fallbackChatId);
        if (fallbackTab) {
          selectChat({
            chatId: fallbackTab.id,
            appId: fallbackTab.appId,
            preserveTabOrder: true,
          });
          const fallbackPresentation =
            presentationByChatIdRef.current.get(fallbackTab.id) ??
            neutralPresentation(fallbackTab.id);
          restorePresentation(fallbackPresentation, fallbackTab.appId, {
            chatId: fallbackTab.id,
          });
          presentedChatIdRef.current = fallbackTab.id;
        }
      }
      for (const id of idsToClose) {
        presentationByChatIdRef.current.delete(id);
      }
    },
    [
      clearNotification,
      closeMultipleTabs,
      selectedChatId,
      chatsById,
      neutralPresentation,
      restorePresentation,
      selectChat,
    ],
  );

  const handleCloseOtherTabs = (keepChatId: number) => {
    const idsToClose = orderedChatIds.filter((id) => id !== keepChatId);
    // Always switch to the kept tab if we're not already on it
    const fallback = selectedChatId !== keepChatId ? keepChatId : undefined;
    closeTabsAndClearNotifications(idsToClose, fallback);
  };

  const handleCloseTabsToRight = (chatId: number) => {
    const chatIndex = orderedChatIds.indexOf(chatId);
    if (chatIndex === -1) return;

    const idsToClose = orderedChatIds.slice(chatIndex + 1);
    // Only switch to this chat if the selected one is being closed
    const fallback =
      selectedChatId !== null && idsToClose.includes(selectedChatId)
        ? chatId
        : undefined;
    closeTabsAndClearNotifications(idsToClose, fallback);
  };

  const handleToggleGroupByApp = () => {
    setGroupTabsByApp((prev) => !prev);
  };

  // Check whether tabs span more than one app (used to enable/disable grouping)
  const hasMultipleApps = useMemo(() => {
    const appIds = new Set<number>();
    for (const chatId of orderedChatIds) {
      const chat = chatsById.get(chatId);
      if (chat) appIds.add(chat.appId);
      if (appIds.size > 1) return true;
    }
    return false;
  }, [orderedChatIds, chatsById]);

  const handleTabDragStart = (
    event: DragEvent<HTMLDivElement>,
    chat: ChatSummary,
    isActive: boolean,
  ) =>
    beginChatTabDrag(event, chat, isActive, {
      enableMultiWindow,
      store,
      setDraggingChatId,
      capturePresentation,
      presentationByChatIdRef,
      neutralPresentation,
      reportAttachmentsBlocked: () => showError(t("moveTabAttachmentsBlocked")),
    });
  const openChatInNewWindow = (chatId: number) => {
    void ipc.windowInfrastructure
      .openEntityInNewWindow({ kind: "chat", id: chatId })
      .catch(showError);
  };
  return (
    <ChatTabsView
      containerRef={containerRef}
      enableMultiWindow={enableMultiWindow}
      hasHydratedTabSession={hasHydratedTabSession}
      adoptCrossWindowTab={adoptCrossWindowTab}
      visibleTabs={visibleTabs}
      selectedChatId={selectedChatId}
      appById={appById}
      draggingChatId={draggingChatId}
      orderedChatIds={orderedChatIds}
      handleCloseTab={handleCloseTab}
      handleTabDragStart={handleTabDragStart}
      setDraggingChatId={setDraggingChatId}
      setRecentViewedChatIds={setRecentViewedChatIds}
      setGroupTabsByApp={setGroupTabsByApp}
      notifiedChatIds={notifiedChatIds}
      handleTabClick={handleTabClick}
      openChatInNewWindow={openChatInNewWindow}
      handleCloseOtherTabs={handleCloseOtherTabs}
      handleCloseTabsToRight={handleCloseTabsToRight}
      groupTabsByApp={groupTabsByApp}
      handleToggleGroupByApp={handleToggleGroupByApp}
      hasMultipleApps={hasMultipleApps}
      reopenClosedTab={reopenClosedTab}
      hasClosedTabs={hasClosedTabs}
      lastClosedTab={lastClosedTab}
      isMac={isMac}
      overflowTabs={overflowTabs}
      overflowTabsForMenu={overflowTabsForMenu}
    />
  );
}
