import { useCallback, useEffect, useRef, useState } from "react";
import type { useStreamChat } from "@/hooks/useStreamChat";
import type { ChatComposerDraft } from "./useChatComposerDraft";

export function useQueuedMessageEditing({
  chatId,
  draft,
  stream,
  isCancellationRequested,
}: {
  chatId?: number;
  draft: ChatComposerDraft;
  stream: Pick<
    ReturnType<typeof useStreamChat>,
    | "queuedMessages"
    | "updateQueuedMessage"
    | "removeQueuedMessage"
    | "reorderQueuedMessages"
    | "isPaused"
    | "clearPauseOnly"
  >;
  isCancellationRequested: boolean;
}) {
  const [editingQueuedMessageId, setEditingQueuedMessageId] = useState<
    string | null
  >(null);
  const {
    clearComposerAfterSubmit,
    clearAttachments,
    selectedComponents,
    setSelectedComponents,
    setVisualEditingSelectedComponent,
    inputValue,
    attachments,
    setInputValue,
    replaceAttachments,
    sendPreviewIframeEvent,
  } = draft;
  const {
    queuedMessages,
    updateQueuedMessage,
    removeQueuedMessage,
    reorderQueuedMessages,
    isPaused,
    clearPauseOnly,
  } = stream;
  // Shared cleanup for exiting queued message editing state
  const resetEditingState = useCallback(() => {
    setEditingQueuedMessageId(null);
    clearComposerAfterSubmit();
    clearAttachments();
  }, [setEditingQueuedMessageId, clearComposerAfterSubmit, clearAttachments]);

  // Clear editing state if the edited queued message is auto-dequeued
  useEffect(() => {
    if (!editingQueuedMessageId) return;
    const stillInQueue = queuedMessages.some(
      (m) => m.id === editingQueuedMessageId,
    );
    if (!stillInQueue) {
      resetEditingState();
    }
  }, [editingQueuedMessageId, queuedMessages, resetEditingState]);

  // Track editing state in a ref for unmount cleanup
  const editingQueuedMessageIdRef = useRef(editingQueuedMessageId);
  editingQueuedMessageIdRef.current = editingQueuedMessageId;

  // Clear editing extras on unmount to avoid leaking state across navigations
  useEffect(() => {
    return () => {
      if (editingQueuedMessageIdRef.current) {
        clearAttachments();
        setSelectedComponents([]);
        setVisualEditingSelectedComponent(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-clear pause state when queue becomes empty (Users expect that deleting
  // all queued messages returns them to normal send mode). Keep the
  // authoritative Stop policy until cancellation settles so a late submission
  // admitted by the stream machine cannot land in an unpaused queue.

  useEffect(() => {
    if (
      chatId &&
      isPaused &&
      queuedMessages.length === 0 &&
      !isCancellationRequested
    ) {
      clearPauseOnly();
    }
  }, [
    chatId,
    isPaused,
    queuedMessages.length,
    isCancellationRequested,
    clearPauseOnly,
  ]);

  // Queue management handlers
  const handleEditQueuedMessage = useCallback(
    (id: string) => {
      const msg = queuedMessages.find((m) => m.id === id);
      if (!msg) return;
      // Auto-save current edits if switching between queued messages
      if (editingQueuedMessageId && editingQueuedMessageId !== id) {
        const componentsToSave =
          selectedComponents && selectedComponents.length > 0
            ? selectedComponents
            : [];
        updateQueuedMessage(editingQueuedMessageId, {
          prompt: inputValue,
          attachments,
          selectedComponents: componentsToSave,
        });
      }
      // Load the message content into the input
      setInputValue(msg.prompt);
      // Restore attachments and selected components from the queued message
      replaceAttachments(msg.attachments ?? []);
      setSelectedComponents(msg.selectedComponents ?? []);
      sendPreviewIframeEvent({ type: "SELECTION_RESTORE_QUEUED" });
      // Reset visual editing target to avoid stale toolbar state
      setVisualEditingSelectedComponent(null);
      // Set editing mode
      setEditingQueuedMessageId(id);
    },
    [
      queuedMessages,
      editingQueuedMessageId,
      inputValue,
      attachments,
      selectedComponents,
      setInputValue,
      replaceAttachments,
      setSelectedComponents,
      setVisualEditingSelectedComponent,
      sendPreviewIframeEvent,
      updateQueuedMessage,
    ],
  );

  const handleMoveUp = useCallback(
    (id: string) => {
      const index = queuedMessages.findIndex((m) => m.id === id);
      if (index > 0) {
        reorderQueuedMessages(index, index - 1);
      }
    },
    [queuedMessages, reorderQueuedMessages],
  );

  const handleMoveDown = useCallback(
    (id: string) => {
      const index = queuedMessages.findIndex((m) => m.id === id);
      if (index >= 0 && index < queuedMessages.length - 1) {
        reorderQueuedMessages(index, index + 1);
      }
    },
    [queuedMessages, reorderQueuedMessages],
  );

  const handleDeleteQueuedMessage = useCallback(
    (id: string) => {
      // Clear editing state if deleting the message being edited
      if (editingQueuedMessageId === id) {
        resetEditingState();
      }
      return removeQueuedMessage(id);
    },
    [editingQueuedMessageId, removeQueuedMessage, resetEditingState],
  );

  return {
    editingQueuedMessageId,
    resetEditingState,
    handleEditQueuedMessage,
    handleDeleteQueuedMessage,
    handleMoveUp,
    handleMoveDown,
  };
}
export type QueuedMessageEditing = ReturnType<typeof useQueuedMessageEditing>;
