import { ipc } from "@/ipc/types";
import { showError } from "@/lib/toast";
import {
  recentViewedChatIdsAtom,
  closedChatIdsAtom,
  sessionOpenedChatIdsAtom,
  chatInputValuesByIdAtom,
  selectedChatIdAtom,
  ensureRecentViewedChatIdAtom,
  persistChatTabSessionAtom,
} from "@/atoms/chatAtoms";
import { selectedAppIdAtom, previewModeAtom } from "@/atoms/appAtoms";
import { terminalOpenByChatIdAtom } from "@/atoms/terminalAtoms";
import {
  selectedFileAtom,
  editorCursorAtom,
  stagedDiffFileAtom,
  isPreviewOpenAtom,
  isChatPanelHiddenAtom,
} from "@/atoms/viewAtoms";
import { selectedComponentsPreviewAtom } from "@/atoms/previewAtoms";
import { resetCommitDialogAtom } from "@/atoms/commitAtoms";
import {
  adoptStoredChatTab,
  assertActiveStoredChatTabInstance,
  getActiveStoredChatTab,
  clearSourceChatTabRemoval,
  hasSourceChatTabRemoval,
  removeActiveStoredChatTab,
} from "@/window_infrastructure/chat_tab_session_storage";
import type { TabInstanceId } from "@/window_infrastructure/types";
import type { ChatTabTransferContext } from "./transferTypes";
import {
  restoreOrderedIdAfterRollback,
  shouldRestorePriorNavigationAfterAdoption,
} from "./helpers";

/** Destination transaction: keep durable adoption until main confirms rollback is safe. */
export async function adoptTransferredChatTab(
  transferId: string,
  {
    store,
    locationHref,
    pathname,
    previewIframeManager,
    chatsById,
    capturePresentation,
    presentationByChatIdRef,
    selectChat,
    restorePresentation,
    presentedChatIdRef,
    publishChatTabOwnership,
    router,
    scrollRestoreGenerationRef,
    navigate,
  }: ChatTabTransferContext,
): Promise<void> {
  const previousRecent = [...store.get(recentViewedChatIdsAtom)];
  const previousClosed = new Set(store.get(closedChatIdsAtom));
  const previousSession = new Set(store.get(sessionOpenedChatIdsAtom));
  const previousDrafts = new Map(store.get(chatInputValuesByIdAtom));
  const previousTerminals = new Map(store.get(terminalOpenByChatIdAtom));
  const previousSelectedChatId = store.get(selectedChatIdAtom);
  const previousSelectedAppId = store.get(selectedAppIdAtom);
  const previousLocationHref = locationHref;
  const previousWasChatRoute = pathname === "/chat";
  const previousSelectedFile = store.get(selectedFileAtom);
  const previousEditorCursor = store.get(editorCursorAtom);
  const previousStagedDiffFile = store.get(stagedDiffFileAtom);
  const previousPreviewMode = store.get(previewModeAtom);
  const previousIsPreviewOpen = store.get(isPreviewOpenAtom);
  const previousIsChatPanelHidden = store.get(isChatPanelHiddenAtom);
  const previousSelectedComponents = store.get(selectedComponentsPreviewAtom);
  const previousIframe =
    previousSelectedAppId === null
      ? null
      : previewIframeManager.getSnapshot(previousSelectedAppId);
  const previousSelectedChat = chatsById.get(previousSelectedChatId ?? -1);
  const previousPresentation = previousSelectedChat
    ? capturePresentation(previousSelectedChat.id, previousSelectedChat.appId)
    : null;
  let adoptedLocally = false;
  let adoptedChatId: number | null = null;
  let adoptedTabInstanceId: TabInstanceId | null = null;
  try {
    const payload = await ipc.windowInfrastructure.adoptChatTabTransfer({
      transferId,
    });
    if (getActiveStoredChatTab(payload.chatId)) {
      await ipc.windowInfrastructure.rejectChatTabTransfer({ transferId });
      throw new Error(
        "This window already has an independent tab for that chat",
      );
    }
    adoptStoredChatTab({
      tabInstanceId: payload.tabInstanceId,
      chatId: payload.chatId,
    });
    adoptedLocally = true;
    adoptedChatId = payload.chatId;
    adoptedTabInstanceId = payload.tabInstanceId;
    store.set(ensureRecentViewedChatIdAtom, payload.chatId);
    store.set(chatInputValuesByIdAtom, (previous) => {
      const next = new Map(previous);
      next.set(payload.chatId, payload.presentation.draftInput);
      return next;
    });
    store.set(terminalOpenByChatIdAtom, (previous) => {
      const next = new Map(previous);
      next.set(payload.chatId, payload.presentation.terminalOpen);
      return next;
    });
    presentationByChatIdRef.current.set(payload.chatId, payload.presentation);
    selectChat({
      chatId: payload.chatId,
      appId: payload.appId,
      preserveTabOrder: true,
    });
    restorePresentation(payload.presentation, payload.appId, {
      chatId: payload.chatId,
    });
    presentedChatIdRef.current = payload.chatId;
    store.set(persistChatTabSessionAtom);
    assertActiveStoredChatTabInstance(payload.tabInstanceId, "present");
    await publishChatTabOwnership();
    await ipc.windowInfrastructure.acknowledgeChatTabTransfer({
      transferId,
    });
    clearSourceChatTabRemoval(transferId);
  } catch (error) {
    if (
      adoptedLocally &&
      adoptedTabInstanceId !== null &&
      hasSourceChatTabRemoval(transferId, adoptedTabInstanceId)
    ) {
      clearSourceChatTabRemoval(transferId);
      return;
    }
    if (adoptedLocally) {
      if (adoptedChatId === null || adoptedTabInstanceId === null) {
        await ipc.windowInfrastructure
          .rejectChatTabTransfer({ transferId })
          .catch(() => undefined);
        showError(new Error("The adopted chat tab identity is missing"));
        return;
      }
      const settlement = await ipc.windowInfrastructure
        .rejectChatTabTransfer({ transferId })
        .catch(() => ({ aborted: false }));
      if (!settlement.aborted) {
        if (hasSourceChatTabRemoval(transferId, adoptedTabInstanceId)) {
          clearSourceChatTabRemoval(transferId);
        } else {
          showError(
            new Error(
              "The tab transfer could not be safely rolled back; the adopted tab was retained",
            ),
          );
        }
        return;
      }
      const rolledBackChatId = adoptedChatId;
      presentationByChatIdRef.current.delete(rolledBackChatId);
      try {
        removeActiveStoredChatTab(adoptedTabInstanceId);
      } catch (rollbackError) {
        showError(rollbackError);
        return;
      }
      store.set(recentViewedChatIdsAtom, (current) =>
        restoreOrderedIdAfterRollback(
          current,
          previousRecent,
          rolledBackChatId,
        ),
      );
      store.set(closedChatIdsAtom, (current) => {
        const next = new Set(current);
        if (previousClosed.has(rolledBackChatId)) next.add(rolledBackChatId);
        else next.delete(rolledBackChatId);
        return next;
      });
      store.set(sessionOpenedChatIdsAtom, (current) => {
        const next = new Set(current);
        if (previousSession.has(rolledBackChatId)) next.add(rolledBackChatId);
        else next.delete(rolledBackChatId);
        return next;
      });
      store.set(chatInputValuesByIdAtom, (current) => {
        const next = new Map(current);
        if (previousDrafts.has(rolledBackChatId)) {
          next.set(rolledBackChatId, previousDrafts.get(rolledBackChatId)!);
        } else {
          next.delete(rolledBackChatId);
        }
        return next;
      });
      store.set(terminalOpenByChatIdAtom, (current) => {
        const next = new Map(current);
        if (previousTerminals.has(rolledBackChatId)) {
          next.set(rolledBackChatId, previousTerminals.get(rolledBackChatId)!);
        } else {
          next.delete(rolledBackChatId);
        }
        return next;
      });
      const currentHref = router.state.location.href;
      const shouldRestorePriorNavigation =
        shouldRestorePriorNavigationAfterAdoption(
          store.get(selectedChatIdAtom),
          rolledBackChatId,
          router.state.location.pathname,
          currentHref,
          previousLocationHref,
        );
      if (
        shouldRestorePriorNavigation &&
        previousWasChatRoute &&
        previousSelectedChat &&
        previousPresentation
      ) {
        selectChat({
          chatId: previousSelectedChat.id,
          appId: previousSelectedChat.appId,
          preserveTabOrder: true,
        });
        restorePresentation(previousPresentation, previousSelectedChat.appId, {
          chatId: previousSelectedChat.id,
        });
        presentedChatIdRef.current = previousSelectedChat.id;
      } else if (shouldRestorePriorNavigation) {
        scrollRestoreGenerationRef.current += 1;
        store.set(selectedChatIdAtom, null);
        presentedChatIdRef.current = null;
        store.set(selectedAppIdAtom, previousSelectedAppId);
        store.set(selectedFileAtom, previousSelectedFile);
        store.set(editorCursorAtom, previousEditorCursor);
        // This branch restores the presentation by hand rather than through
        // restorePresentation, so it has to drop the commit dialog itself:
        // the staged diff below replaces what was displayed, and no chat is
        // selected afterwards, so a dialog left open would belong to
        // nothing.
        store.set(resetCommitDialogAtom);
        store.set(stagedDiffFileAtom, previousStagedDiffFile);
        store.set(previewModeAtom, previousPreviewMode);
        store.set(isPreviewOpenAtom, previousIsPreviewOpen);
        store.set(isChatPanelHiddenAtom, previousIsChatPanelHidden);
        store.set(selectedComponentsPreviewAtom, previousSelectedComponents);
        if (previousSelectedAppId !== null && previousIframe) {
          previewIframeManager.send(previousSelectedAppId, {
            type: "RESTORE_PRESENTATION",
            history: previousIframe.history,
            position: previousIframe.position,
            // This restores live state, which still carries its
            // provenance — the "app" default is only for presentations
            // saved before provenance was tracked. Dropping it here would
            // downgrade a route the user picked and send a recording
            // started afterwards to the app root instead.
            source: previousIframe.currentUrlSource,
          });
        }
        void navigate({ to: previousLocationHref });
      }
      await publishChatTabOwnership().catch(() => undefined);
    }
    if (!adoptedLocally) {
      await ipc.windowInfrastructure
        .rejectChatTabTransfer({ transferId })
        .catch(() => undefined);
    }
    showError(error);
  }
}
