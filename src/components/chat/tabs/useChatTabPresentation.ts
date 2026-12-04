import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { useStore } from "jotai";
import type { useRouter } from "@tanstack/react-router";
import type { usePreviewIframeManager } from "@/preview_iframe/PreviewIframeProvider";
import type { ChatSummary } from "@/lib/schemas";
import type { ChatTabPresentationState } from "@/window_infrastructure/types";
import { chatInputValuesByIdAtom, selectedChatIdAtom } from "@/atoms/chatAtoms";
import { terminalOpenByChatIdAtom } from "@/atoms/terminalAtoms";
import {
  selectedFileAtom,
  editorCursorAtom,
  stagedDiffFileAtom,
  isPreviewOpenAtom,
  isChatPanelHiddenAtom,
} from "@/atoms/viewAtoms";
import { resetCommitDialogAtom } from "@/atoms/commitAtoms";
import { previewModeAtom } from "@/atoms/appAtoms";
import { selectedComponentsPreviewAtom } from "@/atoms/previewAtoms";
import { getMessagesScrollViewport, restoreMessagesScrollTop } from "./browser";
import {
  consumePreNavigationPresentationCapture,
  shouldCapturePresentationBeforeNavigation,
  type PreNavigationPresentationCapture,
} from "./helpers";

/** Window-local presentation only; route and iframe lifecycle retain their existing owners. */
export function useChatTabPresentation({
  selectedChatId,
  store,
  previewIframeManager,
  pathname,
  router,
  chatsById,
}: {
  selectedChatId: number | null;
  store: ReturnType<typeof useStore>;
  previewIframeManager: Pick<
    ReturnType<typeof usePreviewIframeManager>,
    "getSnapshot" | "send" | "hasTarget"
  >;
  pathname: string;
  router: Pick<ReturnType<typeof useRouter>, "subscribe">;
  chatsById: Map<number, ChatSummary>;
}) {
  const scrollRestoreGenerationRef = useRef(0);
  const presentationByChatIdRef = useRef(
    new Map<number, ChatTabPresentationState>(),
  );
  const presentedChatIdRef = useRef(selectedChatId);
  const preNavigationPresentationCaptureRef =
    useRef<PreNavigationPresentationCapture | null>(null);
  useEffect(
    () => () => {
      scrollRestoreGenerationRef.current += 1;
    },
    [],
  );
  const neutralPresentation = useCallback(
    (chatId: number): ChatTabPresentationState => ({
      draftInput: store.get(chatInputValuesByIdAtom).get(chatId) ?? "",
      scrollTop: 0,
      selectedFile: null,
      editorCursor: null,
      stagedDiffFile: null,
      previewHistory: [],
      previewHistoryPosition: 0,
      previewRouteSource: "none",
      previewMode: "preview",
      isPreviewOpen: true,
      isChatPanelHidden: false,
      terminalOpen: store.get(terminalOpenByChatIdAtom).get(chatId) ?? false,
      selectedComponents: [],
    }),
    [store],
  );

  const capturePresentation = useCallback(
    (chatId: number, appId: number) => {
      const messages = getMessagesScrollViewport();
      if (
        pathname !== "/chat" ||
        presentedChatIdRef.current !== chatId ||
        !messages
      ) {
        return (
          presentationByChatIdRef.current.get(chatId) ??
          neutralPresentation(chatId)
        );
      }
      const iframe = previewIframeManager.getSnapshot(appId);
      return {
        draftInput: store.get(chatInputValuesByIdAtom).get(chatId) ?? "",
        scrollTop: messages.scrollTop,
        selectedFile: store.get(selectedFileAtom),
        editorCursor: store.get(editorCursorAtom),
        stagedDiffFile: store.get(stagedDiffFileAtom),
        previewHistory: [...iframe.history],
        previewHistoryPosition: iframe.position,
        previewRouteSource: iframe.currentUrlSource,
        previewMode: store.get(previewModeAtom),
        isPreviewOpen: store.get(isPreviewOpenAtom),
        isChatPanelHidden: store.get(isChatPanelHiddenAtom),
        terminalOpen: store.get(terminalOpenByChatIdAtom).get(chatId) ?? false,
        selectedComponents: store.get(selectedComponentsPreviewAtom),
      };
    },
    [neutralPresentation, pathname, previewIframeManager, store],
  );

  const restorePresentation = useCallback(
    (
      presentation: ChatTabPresentationState,
      appId: number,
      options: { restoreComponents?: boolean; chatId?: number } = {},
    ) => {
      store.set(selectedFileAtom, presentation.selectedFile);
      store.set(editorCursorAtom, presentation.editorCursor);
      // The tab's own staged diff replaces whatever was displayed, so a commit
      // dialog - or a pending return to one - belongs to the tab we just left.
      store.set(resetCommitDialogAtom);
      store.set(stagedDiffFileAtom, presentation.stagedDiffFile);
      store.set(previewModeAtom, presentation.previewMode);
      store.set(isPreviewOpenAtom, presentation.isPreviewOpen);
      store.set(isChatPanelHiddenAtom, presentation.isChatPanelHidden);
      const presentationChatId = options.chatId;
      if (presentationChatId !== undefined) {
        store.set(terminalOpenByChatIdAtom, (previous) => {
          const next = new Map(previous);
          next.set(presentationChatId, presentation.terminalOpen);
          return next;
        });
      }
      previewIframeManager.send(appId, {
        type: "RESTORE_PRESENTATION",
        history: presentation.previewHistory,
        position: presentation.previewHistoryPosition,
        source: presentation.previewRouteSource,
        preserveHistoryOnNextReplacement:
          !previewIframeManager.hasTarget(appId),
      });
      const scrollRestoreGeneration = ++scrollRestoreGenerationRef.current;
      restoreMessagesScrollTop(
        presentation.scrollTop,
        () =>
          scrollRestoreGeneration === scrollRestoreGenerationRef.current &&
          (options.chatId === undefined ||
            store.get(selectedChatIdAtom) === options.chatId),
      );
      if (options.restoreComponents !== false) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (
              scrollRestoreGeneration !== scrollRestoreGenerationRef.current ||
              (options.chatId !== undefined &&
                store.get(selectedChatIdAtom) !== options.chatId)
            ) {
              return;
            }
            store.set(
              selectedComponentsPreviewAtom,
              presentation.selectedComponents,
            );
            previewIframeManager.send(appId, {
              type: "SELECTION_RESTORE_QUEUED",
            });
          });
        });
      }
    },
    [previewIframeManager, store],
  );

  useEffect(
    () =>
      router.subscribe("onBeforeNavigate", (navigation) => {
        const presentedChatId = presentedChatIdRef.current;
        if (presentedChatId === null) return;
        const fromSearch = navigation.fromLocation?.search as
          | { id?: unknown }
          | undefined;
        const toSearch = navigation.toLocation.search as { id?: unknown };
        const fromChatId =
          typeof fromSearch?.id === "number" ? fromSearch.id : null;
        const toChatId = typeof toSearch.id === "number" ? toSearch.id : null;
        if (
          !shouldCapturePresentationBeforeNavigation(
            presentedChatId,
            navigation.fromLocation?.pathname,
            fromChatId,
            navigation.toLocation.pathname,
            toChatId,
          )
        ) {
          return;
        }
        const presentedChat = chatsById.get(presentedChatId);
        if (!presentedChat) return;
        presentationByChatIdRef.current.set(
          presentedChatId,
          capturePresentation(presentedChatId, presentedChat.appId),
        );
        preNavigationPresentationCaptureRef.current = {
          fromChatId: presentedChatId,
          toChatId,
        };
      }),
    [capturePresentation, chatsById, router],
  );

  useLayoutEffect(() => {
    const previousChatId = presentedChatIdRef.current;
    const capturedBeforeNavigation = consumePreNavigationPresentationCapture(
      preNavigationPresentationCaptureRef,
      previousChatId,
      selectedChatId,
    );
    if (previousChatId === selectedChatId) return;

    if (previousChatId !== null && !capturedBeforeNavigation) {
      const previousChat = chatsById.get(previousChatId);
      if (previousChat) {
        presentationByChatIdRef.current.set(
          previousChat.id,
          capturePresentation(previousChat.id, previousChat.appId),
        );
      }
    }

    if (selectedChatId === null) {
      scrollRestoreGenerationRef.current += 1;
    } else {
      const selectedChat = chatsById.get(selectedChatId);
      if (selectedChat) {
        const presentation =
          presentationByChatIdRef.current.get(selectedChat.id) ??
          neutralPresentation(selectedChat.id);
        restorePresentation(presentation, selectedChat.appId, {
          chatId: selectedChat.id,
        });
      }
    }
    presentedChatIdRef.current = selectedChatId;
  }, [
    capturePresentation,
    chatsById,
    neutralPresentation,
    restorePresentation,
    selectedChatId,
  ]);

  return {
    scrollRestoreGenerationRef,
    presentationByChatIdRef,
    presentedChatIdRef,
    preNavigationPresentationCaptureRef,
    neutralPresentation,
    capturePresentation,
    restorePresentation,
  };
}
export type ChatTabPresentation = ReturnType<typeof useChatTabPresentation>;
