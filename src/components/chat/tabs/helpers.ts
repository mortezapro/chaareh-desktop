import type { ChatSummary } from "@/lib/schemas";
import {
  MIN_VISIBLE_TAB_WIDTH_PX,
  TAB_GAP_PX,
  OVERFLOW_TRIGGER_WIDTH_PX,
} from "./constants";
export function shouldRestorePriorNavigationAfterAdoption(
  currentSelectedChatId: number | null,
  adoptedChatId: number,
  currentPathname: string,
  currentHref: string,
  previousHref: string,
): boolean {
  return (
    currentSelectedChatId === adoptedChatId &&
    (currentPathname === "/chat" || currentHref === previousHref)
  );
}

export function restoreOrderedIdAfterRollback(
  current: number[],
  previous: number[],
  id: number,
): number[] {
  const withoutId = current.filter((candidate) => candidate !== id);
  const previousIndex = previous.indexOf(id);
  if (previousIndex === -1) return withoutId;

  const following = previous
    .slice(previousIndex + 1)
    .find((candidate) => withoutId.includes(candidate));
  if (following !== undefined) {
    const insertionIndex = withoutId.indexOf(following);
    return [
      ...withoutId.slice(0, insertionIndex),
      id,
      ...withoutId.slice(insertionIndex),
    ];
  }
  const preceding = previous
    .slice(0, previousIndex)
    .reverse()
    .find((candidate) => withoutId.includes(candidate));
  if (preceding !== undefined) {
    const insertionIndex = withoutId.indexOf(preceding) + 1;
    return [
      ...withoutId.slice(0, insertionIndex),
      id,
      ...withoutId.slice(insertionIndex),
    ];
  }
  return [id, ...withoutId];
}

/**
 * Returns an ordered list of chat IDs to display as tabs.
 *
 * @param recentViewedChatIds - IDs in the order they were recently viewed
 * @param chats - All available chats
 * @param closedChatIds - IDs of explicitly closed tabs
 * @param sessionOpenedChatIds - IDs of chats opened in the current session.
 *   If empty, no tabs will be shown (session-scoped behavior). This is intentional:
 *   tabs only appear for chats explicitly opened during the current app session.
 */
export function getOrderedRecentChatIds(
  recentViewedChatIds: number[],
  chats: ChatSummary[],
  closedChatIds: Set<number> = new Set(),
  sessionOpenedChatIds: Set<number> = new Set(),
): number[] {
  if (chats.length === 0) return [];

  const chatIds = new Set(chats.map((chat) => chat.id));
  const ordered: number[] = [];
  const seen = new Set<number>();

  // Helper to check if a chat ID should be shown as a tab
  const canShow = (id: number) =>
    !seen.has(id) && !closedChatIds.has(id) && sessionOpenedChatIds.has(id);

  for (const chatId of recentViewedChatIds) {
    if (chatIds.has(chatId) && canShow(chatId)) {
      ordered.push(chatId);
      seen.add(chatId);
    }
  }

  // Add remaining chats that were opened in this session but not in recentViewedChatIds
  for (const chat of chats) {
    if (canShow(chat.id)) {
      ordered.push(chat.id);
      seen.add(chat.id);
    }
  }

  return ordered;
}

export function addFinishedChatNotification(
  notifiedChatIds: Set<number>,
  finishedChatId: number,
  selectedChatId: number | null,
): Set<number> {
  if (
    finishedChatId === selectedChatId ||
    notifiedChatIds.has(finishedChatId)
  ) {
    return notifiedChatIds;
  }
  const next = new Set(notifiedChatIds);
  next.add(finishedChatId);
  return next;
}

export function getVisibleTabCapacity(
  containerWidth: number,
  totalTabs: number,
  minTabWidth = MIN_VISIBLE_TAB_WIDTH_PX,
): number {
  if (containerWidth <= 0 || totalTabs <= 0) return 0;

  const withoutOverflow = Math.max(
    1,
    Math.floor((containerWidth + TAB_GAP_PX) / (minTabWidth + TAB_GAP_PX)),
  );

  if (totalTabs <= withoutOverflow) {
    return withoutOverflow;
  }

  const withOverflow = Math.max(
    1,
    Math.floor(
      (containerWidth - OVERFLOW_TRIGGER_WIDTH_PX + TAB_GAP_PX) /
        (minTabWidth + TAB_GAP_PX),
    ),
  );

  return Math.min(withOverflow, totalTabs);
}

export function applySelectionToOrderedChatIds(
  orderedChatIds: number[],
  selectedChatId: number,
  visibleTabCount: number,
): number[] {
  const selectedIndex = orderedChatIds.indexOf(selectedChatId);
  if (selectedIndex === -1) {
    // Unknown chat ID — don't modify the order. The caller should
    // ensure selectedChatId is valid before invoking this function.
    return orderedChatIds;
  }

  if (selectedIndex < visibleTabCount) {
    return orderedChatIds;
  }

  const nextIds = [...orderedChatIds];
  nextIds.splice(selectedIndex, 1);
  nextIds.unshift(selectedChatId);
  return nextIds;
}

export function reorderVisibleChatIds(
  orderedChatIds: number[],
  visibleTabCount: number,
  sourceChatId: number,
  targetChatId: number,
): number[] {
  const visibleIds = orderedChatIds.slice(0, visibleTabCount);
  const sourceIndex = visibleIds.indexOf(sourceChatId);
  const targetIndex = visibleIds.indexOf(targetChatId);

  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return orderedChatIds;
  }

  const nextVisible = [...visibleIds];
  const [movedId] = nextVisible.splice(sourceIndex, 1);
  nextVisible.splice(targetIndex, 0, movedId);

  return [...nextVisible, ...orderedChatIds.slice(visibleTabCount)];
}

export function shouldPrepareCrossWindowTransfer(
  enableMultiWindow: boolean,
  hasAttachments = false,
): boolean {
  return enableMultiWindow && !hasAttachments;
}

export function shouldSkipChatSelection(
  selectedChatId: number | null,
  nextChatId: number,
  pathname: string,
): boolean {
  return selectedChatId === nextChatId && pathname === "/chat";
}

export function shouldCapturePresentationBeforeNavigation(
  presentedChatId: number | null,
  fromPathname: string | undefined,
  fromChatId: number | null,
  toPathname: string,
  toChatId: number | null,
): boolean {
  return (
    presentedChatId !== null &&
    fromPathname === "/chat" &&
    fromChatId === presentedChatId &&
    (toPathname !== "/chat" || toChatId !== presentedChatId)
  );
}

export interface PreNavigationPresentationCapture {
  fromChatId: number;
  toChatId: number | null;
}

export function matchesPreNavigationPresentationCapture(
  capture: PreNavigationPresentationCapture | null,
  previousChatId: number | null,
  selectedChatId: number | null,
): boolean {
  return (
    capture?.fromChatId === previousChatId &&
    capture.toChatId === selectedChatId
  );
}

export function consumePreNavigationPresentationCapture(
  captureRef: { current: PreNavigationPresentationCapture | null },
  previousChatId: number | null,
  selectedChatId: number | null,
): boolean {
  const capture = captureRef.current;
  captureRef.current = null;
  return (
    previousChatId !== selectedChatId &&
    matchesPreNavigationPresentationCapture(
      capture,
      previousChatId,
      selectedChatId,
    )
  );
}

export function shouldRemoveTransferredChatFromRenderer(
  currentTabInstanceId: string | null,
  transferredTabInstanceId: string,
): boolean {
  return (
    currentTabInstanceId === null ||
    currentTabInstanceId === transferredTabInstanceId
  );
}

export function partitionChatsByVisibleCount(
  orderedChats: ChatSummary[],
  visibleTabCount: number,
): { visibleTabs: ChatSummary[]; overflowTabs: ChatSummary[] } {
  return {
    visibleTabs: orderedChats.slice(0, visibleTabCount),
    overflowTabs: orderedChats.slice(visibleTabCount),
  };
}

/**
 * Reorders chat IDs so that tabs for the same app are grouped together.
 * Within each app group the original relative order is preserved.
 * App groups are ordered by the position of their first chat in the input.
 */
export function groupChatIdsByApp(
  orderedChatIds: number[],
  chatsById: Map<number, ChatSummary>,
): number[] {
  // Build groups keyed by appId, preserving encounter order via a Map.
  const groups = new Map<number, number[]>();
  for (const chatId of orderedChatIds) {
    const chat = chatsById.get(chatId);
    const appId = chat?.appId ?? -1;
    let group = groups.get(appId);
    if (!group) {
      group = [];
      groups.set(appId, group);
    }
    group.push(chatId);
  }
  // Flatten groups (Map preserves insertion order → first-seen app comes first).
  return Array.from(groups.values()).flat();
}

export function getFallbackChatIdAfterClose(
  tabs: ChatSummary[],
  closedChatId: number,
): number | null {
  const closedIndex = tabs.findIndex((tab) => tab.id === closedChatId);
  if (closedIndex === -1) return null;

  const remainingTabs = tabs.filter((tab) => tab.id !== closedChatId);
  if (remainingTabs.length === 0) return null;

  const fallbackIndex = Math.min(closedIndex, remainingTabs.length - 1);
  return remainingTabs[fallbackIndex]?.id ?? null;
}

export function isSameIdOrder(left: number[], right: number[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export function getChatTitleExcerpt(title: string, maxLength = 140): string {
  if (title.length <= maxLength) return title;
  return `${title.slice(0, maxLength - 3)}...`;
}
