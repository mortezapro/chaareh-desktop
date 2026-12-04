import { useCallback, useMemo } from "react";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { chatInputValuesByIdAtom } from "@/atoms/chatAtoms";
import { chatAnnotationsAtom } from "@/atoms/chatAnnotationAtoms";
import {
  selectedComponentsPreviewAtom,
  previewIframeRefAtom,
  visualEditingSelectedComponentAtom,
  currentComponentCoordinatesAtom,
  pendingVisualChangesAtom,
} from "@/atoms/previewAtoms";
import { dismissedImageGenerationJobIdsAtom } from "@/atoms/imageGenerationAtoms";
import { useAttachments } from "@/hooks/useAttachments";
import { useChatImageGenerationJobs } from "@/image_generation/hooks";
import { useSendPreviewIframeEvent } from "@/preview_iframe/usePreviewIframe";

/** Window-local draft state; streaming and queue ownership remain in the chat actor. */
export function useChatComposerDraft(
  chatId: number | undefined,
  appId: number | null,
) {
  const inputValuesById = useAtomValue(chatInputValuesByIdAtom);
  const setInputValuesById = useSetAtom(chatInputValuesByIdAtom);
  const inputValue = chatId ? (inputValuesById.get(chatId) ?? "") : "";
  const setInputValue = useCallback(
    (newValue: string | ((prev: string) => string)) => {
      if (!chatId) return;

      setInputValuesById((currentMap) => {
        const prev = currentMap.get(chatId) ?? "";
        const next = typeof newValue === "function" ? newValue(prev) : newValue;
        const newMap = new Map(currentMap);
        newMap.set(chatId, next);
        return newMap;
      });
    },
    [chatId, setInputValuesById],
  );
  const [allChatAnnotations, setAllChatAnnotations] =
    useAtom(chatAnnotationsAtom);
  const chatAnnotations = useMemo(
    () => (chatId ? (allChatAnnotations.get(chatId) ?? []) : []),
    [allChatAnnotations, chatId],
  );
  const [selectedComponents, setSelectedComponents] = useAtom(
    selectedComponentsPreviewAtom,
  );
  const previewIframeRef = useAtomValue(previewIframeRefAtom);
  const setVisualEditingSelectedComponent = useSetAtom(
    visualEditingSelectedComponentAtom,
  );
  const setCurrentComponentCoordinates = useSetAtom(
    currentComponentCoordinatesAtom,
  );
  const setPendingVisualChanges = useSetAtom(pendingVisualChangesAtom);
  const sendPreviewIframeEvent = useSendPreviewIframeEvent(appId);
  const store = useStore();
  const attachmentState = useAttachments();
  // Image generation jobs for auto-adding to chat on send
  const chatImageJobs = useChatImageGenerationJobs();
  const [dismissedImageJobIds, setDismissedImageJobIds] = useAtom(
    dismissedImageGenerationJobIdsAtom,
  );
  const visibleSuccessfulImageJobs = useMemo(() => {
    const appJobs = appId
      ? chatImageJobs.filter((job) => job.targetAppId === appId)
      : chatImageJobs;
    return appJobs.filter(
      (job) =>
        !dismissedImageJobIds.has(job.id) &&
        job.status === "success" &&
        job.result,
    );
  }, [chatImageJobs, dismissedImageJobIds, appId]);
  const hasSuccessfulImageJobs = visibleSuccessfulImageJobs.length > 0;

  // Shared cleanup run after a submit consumes the composer's contents: clears
  // the input, any selected/visual-editing components, and the preview overlay.
  // Attachments are cleared separately because their timing varies by path
  // (they must be handed to stream/queue first, then cleared).
  const clearComposerAfterSubmit = useCallback(() => {
    setInputValue("");
    setSelectedComponents([]);
    sendPreviewIframeEvent({ type: "PICKER_DEACTIVATED" });
    setVisualEditingSelectedComponent(null);
    // Clear overlays in the preview iframe
    if (previewIframeRef?.contentWindow) {
      previewIframeRef.contentWindow.postMessage(
        { type: "clear-chareh-component-overlays" },
        "*",
      );
    }
  }, [
    setInputValue,
    setSelectedComponents,
    sendPreviewIframeEvent,
    setVisualEditingSelectedComponent,
    previewIframeRef,
  ]);

  return {
    ...attachmentState,
    inputValue,
    setInputValue,
    chatAnnotations,
    setAllChatAnnotations,
    selectedComponents,
    setSelectedComponents,
    previewIframeRef,
    setVisualEditingSelectedComponent,
    setCurrentComponentCoordinates,
    setPendingVisualChanges,
    sendPreviewIframeEvent,
    store,
    visibleSuccessfulImageJobs,
    hasSuccessfulImageJobs,
    setDismissedImageJobIds,
    clearComposerAfterSubmit,
  };
}
export type ChatComposerDraft = ReturnType<typeof useChatComposerDraft>;
