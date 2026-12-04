import { ipc } from "@/ipc/types";
import { showError } from "@/lib/toast";
import {
  recentViewedChatIdsAtom,
  closedChatIdsAtom,
  sessionOpenedChatIdsAtom,
  chatInputValuesByIdAtom,
  selectedChatIdAtom,
  removeTransferredChatTabAtom,
  persistChatTabSessionAtom,
} from "@/atoms/chatAtoms";
import { terminalOpenByChatIdAtom } from "@/atoms/terminalAtoms";
import {
  assertActiveStoredChatTabInstance,
  getActiveStoredChatTab,
  chatTabSessionStorageKey,
  getActiveWindowSessionId,
  markSourceChatTabRemoval,
  clearSourceChatTabRemoval,
} from "@/window_infrastructure/chat_tab_session_storage";
import { restoreLocalStorageSnapshot } from "./browser";
import { shouldRemoveTransferredChatFromRenderer } from "./helpers";
import type {
  SourceTabRemovalContext,
  SourceTabRemoval,
} from "./transferTypes";

/** Source receipt is sent only after the tab is durably absent. */
export async function removeTransferredChatTab(
  { transferId, tabInstanceId, chatId }: SourceTabRemoval,
  {
    store,
    chatsById,
    capturePresentation,
    orderedChatIds,
    selectChat,
    presentationByChatIdRef,
    neutralPresentation,
    restorePresentation,
    presentedChatIdRef,
    scrollRestoreGenerationRef,
    navigate,
  }: SourceTabRemovalContext,
): Promise<void> {
  try {
    // Missing storage is not a removal receipt: cross-window startup
    // deduplication can remove the durable entry while this renderer
    // still owns the live tab. Always reconcile the in-memory state.
    const currentStoredTab = getActiveStoredChatTab(chatId);
    if (
      !shouldRemoveTransferredChatFromRenderer(
        currentStoredTab?.tabInstanceId ?? null,
        tabInstanceId,
      )
    ) {
      markSourceChatTabRemoval(transferId, tabInstanceId);
      await ipc.windowInfrastructure.confirmSourceChatTabRemoval({
        transferId,
        tabInstanceId,
        chatId,
      });
      return;
    }
    const storageKey = chatTabSessionStorageKey(getActiveWindowSessionId());
    const previousStorage = window.localStorage.getItem(storageKey);
    const previousRecent = [...store.get(recentViewedChatIdsAtom)];
    const previousClosed = new Set(store.get(closedChatIdsAtom));
    const previousSession = new Set(store.get(sessionOpenedChatIdsAtom));
    const previousDrafts = new Map(store.get(chatInputValuesByIdAtom));
    const previousTerminals = new Map(store.get(terminalOpenByChatIdAtom));
    const previousSelectedChatId = store.get(selectedChatIdAtom);
    const movedChat = chatsById.get(chatId);
    const movedPresentation = movedChat
      ? capturePresentation(chatId, movedChat.appId)
      : null;
    try {
      const remaining = orderedChatIds.filter((id) => id !== chatId);
      store.set(removeTransferredChatTabAtom, chatId);
      if (store.get(selectedChatIdAtom) === chatId) {
        const fallback = remaining[0];
        const fallbackChat = fallback ? chatsById.get(fallback) : undefined;
        if (fallbackChat) {
          selectChat({
            chatId: fallbackChat.id,
            appId: fallbackChat.appId,
            preserveTabOrder: true,
          });
          const fallbackPresentation =
            presentationByChatIdRef.current.get(fallbackChat.id) ??
            neutralPresentation(fallbackChat.id);
          restorePresentation(fallbackPresentation, fallbackChat.appId, {
            chatId: fallbackChat.id,
          });
          presentedChatIdRef.current = fallbackChat.id;
        } else {
          scrollRestoreGenerationRef.current += 1;
          store.set(selectedChatIdAtom, null);
          presentedChatIdRef.current = null;
          void navigate({ to: "/" });
        }
      }
      store.set(persistChatTabSessionAtom);
      assertActiveStoredChatTabInstance(tabInstanceId, "absent");
      markSourceChatTabRemoval(transferId, tabInstanceId);
      await ipc.windowInfrastructure.confirmSourceChatTabRemoval({
        transferId,
        tabInstanceId,
        chatId,
      });
      presentationByChatIdRef.current.delete(chatId);
    } catch (error) {
      restoreLocalStorageSnapshot(storageKey, previousStorage);
      clearSourceChatTabRemoval(transferId);
      store.set(recentViewedChatIdsAtom, previousRecent);
      store.set(closedChatIdsAtom, previousClosed);
      store.set(sessionOpenedChatIdsAtom, previousSession);
      store.set(chatInputValuesByIdAtom, previousDrafts);
      store.set(terminalOpenByChatIdAtom, previousTerminals);
      if (previousSelectedChatId === chatId && movedChat && movedPresentation) {
        selectChat({
          chatId,
          appId: movedChat.appId,
          preserveTabOrder: true,
        });
        restorePresentation(movedPresentation, movedChat.appId, {
          chatId,
        });
        presentedChatIdRef.current = chatId;
      }
      showError(error);
    }
  } catch (error) {
    showError(error);
  }
}
