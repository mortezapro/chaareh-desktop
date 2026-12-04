import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { selectedComponentsPreviewAtom } from "@/atoms/previewAtoms";
import { useOpenPreviewIfSetupRequired } from "@/hooks/useOpenPreviewIfSetupRequired";
import type { useStreamChat } from "@/hooks/useStreamChat";
import type { useChatMode } from "@/hooks/useChatMode";
import type { useVoiceToText } from "@/hooks/useVoiceToText";
import { showError as showErrorToast } from "@/lib/toast";
import { CHAT_PROMPT_LENGTH_LIMIT_MESSAGE } from "@/shared/chatAttachmentLimits";
import {
  buildChatComposerPrompt,
  validateChatComposerPayload,
} from "./payload";
import type { ChatComposerDraft } from "./useChatComposerDraft";
import type { QueuedMessageEditing } from "./useQueuedMessageEditing";

export function useChatComposerSubmit({
  chatId,
  appId,
  hasComposerPayload,
  draft,
  stream,
  queueEditing,
  mode,
  voice,
  onSubmitted,
}: {
  chatId?: number;
  appId: number | null;
  hasComposerPayload: boolean;
  draft: ChatComposerDraft;
  stream: Pick<
    ReturnType<typeof useStreamChat>,
    "streamMessage" | "queueMessage" | "updateQueuedMessage" | "isStreaming"
  >;
  queueEditing: Pick<
    QueuedMessageEditing,
    "editingQueuedMessageId" | "resetEditingState"
  >;
  mode: Pick<
    ReturnType<typeof useChatMode>,
    "selectedModel" | "storedChatMode" | "isLoading"
  >;
  voice: Pick<
    ReturnType<typeof useVoiceToText>,
    "isRecording" | "toggleRecording"
  >;
  onSubmitted: () => void;
}) {
  const { t } = useTranslation("chat");
  const isAwaitingTurnAcceptanceRef = useRef(false);
  const openPreviewIfSetupRequired = useOpenPreviewIfSetupRequired();
  const {
    inputValue,
    setInputValue,
    attachments,
    pendingFiles,
    chatAnnotations,
    setAllChatAnnotations,
    visibleSuccessfulImageJobs,
    setDismissedImageJobIds,
    selectedComponents,
    setSelectedComponents,
    setVisualEditingSelectedComponent,
    sendPreviewIframeEvent,
    previewIframeRef,
    clearAttachments,
    clearSubmittedAttachments,
    clearComposerAfterSubmit,
    store,
  } = draft;
  const { streamMessage, queueMessage, updateQueuedMessage, isStreaming } =
    stream;
  const { editingQueuedMessageId, resetEditingState } = queueEditing;
  const { selectedModel, storedChatMode, isLoading: isChatModeLoading } = mode;
  const { isRecording, toggleRecording } = voice;
  const handleSubmit = async () => {
    if (
      !hasComposerPayload ||
      !chatId ||
      pendingFiles ||
      isAwaitingTurnAcceptanceRef.current
    ) {
      return;
    }

    const submittedAnnotations = chatAnnotations;
    const submittedAnnotationIds = new Set(
      submittedAnnotations.map((annotation) => annotation.id),
    );
    const hideSubmittedAnnotations = () => {
      if (submittedAnnotationIds.size === 0) return;
      setAllChatAnnotations((previous) => {
        const next = new Map(previous);
        const remaining = (next.get(chatId) ?? []).filter(
          (annotation) => !submittedAnnotationIds.has(annotation.id),
        );
        if (remaining.length === 0) next.delete(chatId);
        else next.set(chatId, remaining);
        return next;
      });
    };
    let restoredSubmittedAnnotations = false;
    const restoreSubmittedAnnotations = () => {
      if (submittedAnnotations.length === 0 || restoredSubmittedAnnotations) {
        return;
      }
      restoredSubmittedAnnotations = true;
      setAllChatAnnotations((previous) => {
        const current = previous.get(chatId) ?? [];
        const currentIds = new Set(current.map((annotation) => annotation.id));
        const missing = submittedAnnotations.filter(
          (annotation) => !currentIds.has(annotation.id),
        );
        if (missing.length === 0) return previous;
        const next = new Map(previous);
        next.set(
          chatId,
          [...missing, ...current].sort(
            (left, right) => left.createdAt - right.createdAt,
          ),
        );
        return next;
      });
    };

    if (isRecording) {
      await toggleRecording();
    }

    const currentInput = buildChatComposerPrompt(
      inputValue,
      visibleSuccessfulImageJobs,
      submittedAnnotations,
    );
    const payloadError = validateChatComposerPayload(
      currentInput,
      selectedModel?.provider,
      attachments,
    );
    if (payloadError === "prompt-too-long") {
      showErrorToast(CHAT_PROMPT_LENGTH_LIMIT_MESSAGE);
      return;
    }
    if (payloadError === "unsupported-managed-attachments") {
      showErrorToast(t("taskExperience.attachmentUnsupported"));
      return;
    }
    const submittedInputValue = inputValue;
    const submittedImageJobIds = visibleSuccessfulImageJobs.map(
      (job) => job.id,
    );
    const dismissSubmittedImageJobs = () => {
      if (submittedImageJobIds.length === 0) return;
      setDismissedImageJobIds((previous) => {
        const next = new Set(previous);
        for (const jobId of submittedImageJobIds) next.add(jobId);
        return next;
      });
    };

    // Use all selected components for multi-component editing
    const componentsToSend =
      selectedComponents && selectedComponents.length > 0
        ? selectedComponents
        : [];

    // Handle editing a queued message
    if (editingQueuedMessageId) {
      updateQueuedMessage(editingQueuedMessageId, {
        prompt: currentInput,
        attachments,
        selectedComponents: componentsToSend,
      });
      hideSubmittedAnnotations();
      dismissSubmittedImageJobs();
      resetEditingState();
      return;
    }

    // Queue while actively streaming. When Stop parked the queue but the actor
    // is idle, the main actor appends this prompt and resumes FIFO. Explicit
    // Pause and step-limit pauses instead let this new turn run immediately.
    if (isStreaming) {
      const queued = queueMessage({
        prompt: currentInput,
        attachments,
        selectedComponents: componentsToSend,
      });
      if (queued) {
        // Only clear input, attachments, and components on successful queue
        hideSubmittedAnnotations();
        clearComposerAfterSubmit();
        clearAttachments();
        dismissSubmittedImageJobs();
      }
      // If queue failed, leave input/attachments intact for the user
      return;
    }

    // Not streaming - send immediately. Keep the submitted payload in the
    // composer until main confirms durable acceptance so admission errors
    // (including exhausted Basic Agent quota) never discard the user's work.
    void openPreviewIfSetupRequired(appId);
    let didClearAcceptedPayload = false;
    const clearAcceptedPayload = () => {
      if (didClearAcceptedPayload) return;
      didClearAcceptedPayload = true;
      setInputValue((current) =>
        current === submittedInputValue ? "" : current,
      );
      const currentComponents = store.get(selectedComponentsPreviewAtom);
      if (
        currentComponents.length === componentsToSend.length &&
        currentComponents.every(
          (component, index) => component === componentsToSend[index],
        )
      ) {
        setSelectedComponents([]);
        sendPreviewIframeEvent({ type: "PICKER_DEACTIVATED" });
        setVisualEditingSelectedComponent(null);
        if (previewIframeRef?.contentWindow) {
          previewIframeRef.contentWindow.postMessage(
            { type: "clear-chareh-component-overlays" },
            "*",
          );
        }
      }
      clearSubmittedAttachments(attachments);
      dismissSubmittedImageJobs();
    };
    isAwaitingTurnAcceptanceRef.current = true;
    hideSubmittedAnnotations();
    let wasAccepted = false;
    await streamMessage({
      prompt: currentInput,
      chatId,
      attachments,
      redo: false,
      selectedComponents: componentsToSend,
      requestedChatMode: isChatModeLoading ? null : storedChatMode,
      onAccepted: () => {
        wasAccepted = true;
        isAwaitingTurnAcceptanceRef.current = false;
        clearAcceptedPayload();
      },
      onAcceptanceRejected: () => {
        isAwaitingTurnAcceptanceRef.current = false;
        restoreSubmittedAnnotations();
      },
      onSettled: ({ success, queued }) => {
        isAwaitingTurnAcceptanceRef.current = false;
        if (queued) clearAcceptedPayload();
        if (!success && !queued && !wasAccepted) {
          restoreSubmittedAnnotations();
        }
      },
    });
    onSubmitted();
  };

  return handleSubmit;
}
