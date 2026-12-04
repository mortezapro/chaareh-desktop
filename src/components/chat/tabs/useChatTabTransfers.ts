import { useCallback, useEffect } from "react";
import { earlyChatTabRemovalEvents } from "@/app_wiring/early_renderer_events";
import { adoptTransferredChatTab } from "./adoptTransferredChatTab";
import { removeTransferredChatTab } from "./removeTransferredChatTab";
import type { ChatTabTransferContext } from "./transferTypes";
import type { ChatTabPresentation } from "./useChatTabPresentation";

export function useChatTabTransfers({
  hasHydratedTabSession,
  orderedChatIds,
  presentation,
  ...services
}: Omit<ChatTabTransferContext, keyof ChatTabPresentation> & {
  presentation: ChatTabPresentation;
  hasHydratedTabSession: boolean;
  orderedChatIds: number[];
}) {
  const {
    scrollRestoreGenerationRef,
    presentationByChatIdRef,
    presentedChatIdRef,
    preNavigationPresentationCaptureRef,
    neutralPresentation,
    capturePresentation,
    restorePresentation,
  } = presentation;
  const {
    store,
    chatsById,
    locationHref,
    pathname,
    router,
    navigate,
    previewIframeManager,
    selectChat,
    publishChatTabOwnership,
  } = services;
  const adoptCrossWindowTab = useCallback(
    (transferId: string) =>
      adoptTransferredChatTab(transferId, {
        store,
        locationHref,
        pathname,
        previewIframeManager,
        chatsById,
        selectChat,
        publishChatTabOwnership,
        router,
        navigate,
        scrollRestoreGenerationRef,
        presentationByChatIdRef,
        presentedChatIdRef,
        preNavigationPresentationCaptureRef,
        neutralPresentation,
        capturePresentation,
        restorePresentation,
      }),
    [
      capturePresentation,
      chatsById,
      locationHref,
      navigate,
      pathname,
      previewIframeManager,
      publishChatTabOwnership,
      restorePresentation,
      router,
      selectChat,
      store,
    ],
  );
  useEffect(() => {
    if (!hasHydratedTabSession) return;
    return earlyChatTabRemovalEvents.subscribe((event) => {
      void removeTransferredChatTab(event, {
        store,
        chatsById,
        navigate,
        selectChat,
        orderedChatIds,
        capturePresentation,
        restorePresentation,
        neutralPresentation,
        presentationByChatIdRef,
        presentedChatIdRef,
        scrollRestoreGenerationRef,
      });
    });
  }, [
    capturePresentation,
    chatsById,
    hasHydratedTabSession,
    navigate,
    neutralPresentation,
    orderedChatIds,
    restorePresentation,
    selectChat,
    store,
  ]);
  return adoptCrossWindowTab;
}
