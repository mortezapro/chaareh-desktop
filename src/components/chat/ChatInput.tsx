import { useChatComposerDraft } from "./composer/useChatComposerDraft";
import { useQueuedMessageEditing } from "./composer/useQueuedMessageEditing";
import { useChatComposerSubmit } from "./composer/useChatComposerSubmit";
import { ChatInputActions } from "./composer/ChatInputActions";
import {
  SquareIcon,
  Loader2,
  SendHorizontalIcon,
  Mic,
  MicOff,
} from "lucide-react";
import { useCallback, useEffect, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { useChatMessages } from "@/hooks/useChatMessages";
import { ipc } from "@/ipc/types";
import {
  chatMessagesByIdAtom,
  selectedChatIdAtom,
  agentTodosByChatIdAtom,
} from "@/atoms/chatAtoms";
import { atom, useAtom, useSetAtom, useAtomValue } from "jotai";
import { useStreamChat } from "@/hooks/useStreamChat";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import { isPreviewOpenAtom } from "@/atoms/viewAtoms";
import { useRunApp } from "@/hooks/useRunApp";
import { usePostHog } from "posthog-js/react";
import { TokenBar } from "./TokenBar";
import { useVersions } from "@/hooks/useVersions";
import { AttachmentsList } from "./AttachmentsList";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_attachment_capabilities";
import { DragDropOverlay } from "./DragDropOverlay";
import { FileAttachmentTypeDialog } from "./FileAttachmentTypeDialog";
import {
  showExtraFilesToast,
  showWarning,
  showError as showErrorToast,
} from "@/lib/toast";
import { ChatInputControls } from "../ChatInputControls";
import { ChatErrorBox } from "./ChatErrorBox";
import { AgentConsentBanner } from "./AgentConsentBanner";
import { CancellationBanner } from "./CancellationBanner";
import { useCancellationRequestLatch } from "./useCancellationRequestLatch";
import { TodoList } from "./TodoList";
import { QuestionnaireInput } from "./QuestionnaireInput";
import { QueuedMessagesList } from "./QueuedMessagesList";
import { TestAssertionsInput } from "./TestAssertionsInput";
import { SelectedComponentsDisplay } from "./SelectedComponentDisplay";
import { LexicalChatInput } from "./LexicalChatInput";
import { AuxiliaryActionsMenu } from "./AuxiliaryActionsMenu";
import { ChatImageGenerationStrip } from "./ChatImageGenerationStrip";
import { ImageGeneratorDialog } from "@/components/ImageGeneratorDialog";
import { useChatModeToggle } from "@/hooks/useChatModeToggle";
import { VisualEditingChangesDialog } from "@/components/preview_panel/VisualEditingChangesDialog";
import { useUserBudgetInfo } from "@/hooks/useUserBudgetInfo";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ContextLimitBanner,
  shouldShowContextLimitBanner,
} from "./ContextLimitBanner";
import { useCountTokens } from "@/hooks/useCountTokens";
import { useChats } from "@/hooks/useChats";
import { useRouter } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useVoiceToText } from "@/hooks/useVoiceToText";
import { ischarehProEnabled, isLocalAgentBackedMode } from "@/lib/schemas";
import { isFreeProModel } from "@/lib/freeProModel";
import { ReferencedAppsBar } from "./ReferencedAppsBar";
import { useChatMode } from "@/hooks/useChatMode";
import { getUserInputReadModel } from "@/user_input/read_model";
import { usePendingToolConsents } from "@/user_input/hooks";
import { type PendingToolConsent } from "@/user_input/selectors";
import { ChatAnnotationsTray } from "./ChatAnnotationsTray";
import { hasChatComposerPayload } from "@/lib/serializeChatAnnotations";
import { useProposal } from "@/hooks/useProposal";
export { mapActionToButton } from "./composer/SuggestedActionButtons";

const showTokenBarAtom = atom(false);

export function ChatInput({ chatId }: { chatId?: number }) {
  const { t } = useTranslation("chat");
  const posthog = usePostHog();
  const appId = useAtomValue(selectedAppIdAtom);
  const draft = useChatComposerDraft(chatId, appId);
  const {
    inputValue,
    setInputValue,
    chatAnnotations,
    setSelectedComponents,
    previewIframeRef,
    setVisualEditingSelectedComponent,
    setCurrentComponentCoordinates,
    setPendingVisualChanges,
    sendPreviewIframeEvent,
    store,
    hasSuccessfulImageJobs,
  } = draft;
  const { settings } = useSettings();
  const {
    chat: activeChat,
    selectedMode: chatMode,
    selectedMode,
    storedChatMode,
    selectedModel,
    isLoading: isChatModeLoading,
    setChatMode,
  } = useChatMode(chatId);
  const { refreshVersions } = useVersions(appId);
  const stream = useStreamChat();
  const {
    cancelStream,
    isStreaming,
    isCancellationSettling,
    error,
    setError,
    queuedMessages,
    isPaused,
    pauseQueue,
    resumeQueue,
  } = stream;
  const { isCancellationRequested, requestCancellation } =
    useCancellationRequestLatch({
      chatId,
      isStreaming,
      isCancellationSettling,
    });
  const [showError, setShowError] = useState(true);
  const [isApproving, setIsApproving] = useState(false); // State for approving
  const [isRejecting, setIsRejecting] = useState(false); // State for rejecting
  const messages = useChatMessages(chatId);
  const setMessagesById = useSetAtom(chatMessagesByIdAtom);
  const setIsPreviewOpen = useSetAtom(isPreviewOpenAtom);
  const [showTokenBar, setShowTokenBar] = useAtom(showTokenBarAtom);
  const queryClient = useQueryClient();
  const toggleShowTokenBar = useCallback(() => {
    setShowTokenBar((prev) => !prev);
    queryClient.invalidateQueries({ queryKey: queryKeys.tokenCount.all });
  }, [setShowTokenBar, queryClient]);
  const userInputReadModel = getUserInputReadModel({ store });
  const consentsForThisChat = usePendingToolConsents(chatId);
  const pendingToolConsent = consentsForThisChat[0] ?? null;

  // The read-model adapter owns optimistic hiding, rollback, and stale-request
  // reconciliation so the request snapshot retains exactly one owner.
  const decideConsent = async (
    consent: PendingToolConsent,
    decision: "accept-once" | "accept-always" | "decline",
  ) => {
    await userInputReadModel.respond(consent.requestId, {
      kind: consent.kind === "mcp" ? "mcp-consent" : "agent-consent",
      decision,
    });
  };

  // Get todos for this chat
  const agentTodosByChatId = useAtomValue(agentTodosByChatIdAtom);
  const chatTodos = chatId ? (agentTodosByChatId.get(chatId) ?? []) : [];
  const { refreshAppIframe } = useRunApp();
  const { navigate } = useRouter();
  const setSelectedChatId = useSetAtom(selectedChatIdAtom);
  const { invalidateChats } = useChats(appId);
  const [imageGeneratorOpen, setImageGeneratorOpen] = useState(false);
  const handleOpenImageGenerator = useCallback(() => {
    setImageGeneratorOpen(true);
  }, []);

  // Use the attachments hook
  const {
    attachments,
    isDraggingOver,
    pendingFiles,
    handleFileSelect,
    removeAttachment,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handlePaste,
    confirmPendingFiles,
    cancelPendingFiles,
  } = draft;

  // Use the hook to fetch the proposal
  const {
    proposalResult,
    isLoading: isProposalLoading,
    error: proposalError,
    refreshProposal,
  } = useProposal(chatId, { isStreaming });
  const { proposal, messageId } = proposalResult ?? {};
  useChatModeToggle();

  const lastMessage = messages.at(-1);
  const disableSendButton =
    lastMessage?.role === "assistant" &&
    !lastMessage.approvalState &&
    !!proposal &&
    proposal.type === "code-proposal" &&
    messageId === lastMessage.id;
  const hasComposerPayload = hasChatComposerPayload({
    inputValue,
    attachmentCount: attachments.length,
    hasSuccessfulImageJobs,
    annotationCount: chatAnnotations.length,
  });

  // Extract user message history for terminal-style navigation
  const userMessageHistory = useMemo(() => {
    return messages
      .filter((msg) => msg.role === "user")
      .map((msg) => msg.content)
      .reverse(); // Most recent first
  }, [messages]);

  const { userBudget } = useUserBudgetInfo();
  const isProEnabled = settings ? ischarehProEnabled(settings) : false;

  const handleTranscription = useCallback(
    (text: string) => {
      setInputValue((prev: string) => (prev.trim() ? prev + " " + text : text));
    },
    [setInputValue],
  );

  const { isRecording, isTranscribing, toggleRecording } = useVoiceToText({
    enabled: isProEnabled,
    onTranscription: handleTranscription,
    onError: (message) => showErrorToast(message),
  });

  // Token counting for context limit banner
  const { result: tokenCountResult } = useCountTokens(
    !isStreaming ? (chatId ?? null) : null,
    "",
  );

  const showBanner =
    !isStreaming &&
    tokenCountResult &&
    shouldShowContextLimitBanner({
      totalTokens: tokenCountResult.actualMaxTokens,
      contextWindow: tokenCountResult.contextWindow,
    });

  useEffect(() => {
    if (error) {
      setShowError(true);
    }
  }, [error]);

  const fetchChatMessages = useCallback(async () => {
    if (!chatId) {
      return;
    }
    const chat = await ipc.chat.getChat(chatId);
    setMessagesById((prev) => {
      const next = new Map(prev);
      next.set(chatId, chat.messages);
      return next;
    });
  }, [chatId, setMessagesById]);

  const queueEditing = useQueuedMessageEditing({
    chatId,
    draft,
    stream,
    isCancellationRequested,
  });
  const {
    editingQueuedMessageId,
    resetEditingState,
    handleEditQueuedMessage,
    handleDeleteQueuedMessage,
    handleMoveUp,
    handleMoveDown,
  } = queueEditing;
  const handleSubmit = useChatComposerSubmit({
    chatId,
    appId,
    hasComposerPayload,
    draft,
    stream,
    queueEditing,
    mode: { selectedModel, storedChatMode, isLoading: isChatModeLoading },
    voice: { isRecording, toggleRecording },
    onSubmitted: () => posthog.capture("chat:submit", { chatMode }),
  });

  const handleCancel = () => {
    // A ref-backed optimistic latch closes the same-render double-click window
    // before the stream actor's cancelling projection reaches React.
    if (!requestCancellation()) return;
    // Stopping is non-destructive: queued prompts are parked, never deleted.
    // `isPaused` is a transient latch (resuming, an emptied queue, or a
    // step-limit continue all clear it), so it can be false while the user
    // still has prompts they care about queued — deleting them here silently
    // lost work, including the queue restored (paused) after a restart.
    //
    // The cancel intent also tells the authoritative actor to park the queue.
    // Keeping those actions in one actor transition prevents queue revision
    // races while still parking follow-ups admitted during cancellation.
    // Always reset editing state when cancelling, regardless of pause state
    if (editingQueuedMessageId) {
      resetEditingState();
    }
    if (chatId) {
      // The stream machine reconciles the cancel with the real terminal
      // event (including cancels fired before main registered the stream).
      cancelStream();
    }
  };

  const dismissError = () => {
    setShowError(false);
  };

  const handleNewChat = async () => {
    if (appId) {
      try {
        const newChatId = await ipc.chat.createChat({ appId });
        setSelectedChatId(newChatId);
        navigate({
          to: "/chat",
          search: { id: newChatId },
        });
        await invalidateChats();
      } catch (err) {
        showErrorToast(
          `Failed to create new chat: ${(err as Error).toString()}`,
        );
      }
    } else {
      navigate({ to: "/" });
    }
  };

  const handleApprove = async () => {
    if (!chatId || !messageId || isApproving || isRejecting || isStreaming)
      return;
    console.log(
      `Approving proposal for chatId: ${chatId}, messageId: ${messageId}`,
    );
    setIsApproving(true);
    posthog.capture("chat:approve");
    try {
      const result = await ipc.proposal.approveProposal({
        chatId,
        messageId,
      });
      if (result.extraFiles) {
        showExtraFilesToast({
          files: result.extraFiles,
          error: result.extraFilesError,
          posthog,
        });
      }
      for (const warningMessage of result.warningMessages ?? []) {
        showWarning(warningMessage);
      }
      if (!result.success) {
        setError(result.error ?? "An error occurred while approving");
      }
    } catch (err) {
      console.error("Error approving proposal:", err);
      setError((err as Error)?.message || "An error occurred while approving");
    } finally {
      setIsApproving(false);
      if (settings?.autoExpandPreviewPanel) {
        setIsPreviewOpen(true);
      }
      refreshVersions();

      // Keep same as handleReject
      refreshProposal();
      fetchChatMessages();
    }
  };

  const handleReject = async () => {
    if (!chatId || !messageId || isApproving || isRejecting || isStreaming)
      return;
    console.log(
      `Rejecting proposal for chatId: ${chatId}, messageId: ${messageId}`,
    );
    setIsRejecting(true);
    posthog.capture("chat:reject");
    try {
      await ipc.proposal.rejectProposal({
        chatId,
        messageId,
      });
    } catch (err) {
      console.error("Error rejecting proposal:", err);
      setError((err as Error)?.message || "An error occurred while rejecting");
    } finally {
      setIsRejecting(false);
      // Keep same as handleApprove
      refreshProposal();
      fetchChatMessages();
    }
  };

  if (!settings) {
    return null; // Or loading state
  }

  return (
    <>
      {error && showError && (
        <ChatErrorBox
          onDismiss={dismissError}
          error={error}
          ischarehProEnabled={isProEnabled}
          onStartNewChat={handleNewChat}
          onSwitchToBuildMode={
            isFreeProModel(selectedModel)
              ? undefined
              : () => {
                  void setChatMode("build")
                    .then(dismissError)
                    .catch(() => {});
                }
          }
        />
      )}
      {/* Display loading or error state for proposal */}
      {isProposalLoading && (
        <div className="p-4 text-sm text-muted-foreground">
          {t("loadingProposal")}
        </div>
      )}
      {proposalError && (
        <div className="p-4 text-sm text-red-600">
          {t("errorLoadingProposal", { message: proposalError.message })}
        </div>
      )}
      <div className="p-2 pt-0" data-testid="chat-input-container">
        {selectedModel?.provider === MANAGED_PROVIDER_ID &&
          attachments.length > 0 && (
            <p role="status" className="mb-2 text-sm text-muted-foreground">
              {t("taskExperience.attachmentHelp")}
            </p>
          )}
        {/* Show context limit banner above chat input for visibility */}
        {showBanner && tokenCountResult && (
          <ContextLimitBanner
            totalTokens={tokenCountResult.actualMaxTokens}
            contextWindow={tokenCountResult.contextWindow}
          />
        )}
        {/* Cancelling a turn can take a minute when the agent is mid-tool (a
            test run has to be killed and its isolation torn down). Pinned here
            rather than inline in the transcript, which scrolls away. */}
        {isCancellationRequested && (
          <CancellationBanner appId={activeChat?.appId} />
        )}
        <div
          className={cn(
            "relative flex flex-col border border-border rounded-2xl bg-(--background-lighter) transition-colors duration-200",
            "focus-within:border-primary/30 focus-within:ring-1 focus-within:ring-primary/20",
            isDraggingOver && "ring-2 ring-blue-500 border-blue-500",
            (showBanner || isCancellationRequested) &&
              "rounded-t-none border-t-0",
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {/* Show active questionnaire if exists */}
          <QuestionnaireInput />

          {chatId && <ChatAnnotationsTray chatId={chatId} />}

          {/* Show the recorded-test plan waiting on a review, if any */}
          <TestAssertionsInput />

          {/* Show todo list if there are todos for this chat */}
          {chatTodos.length > 0 && <TodoList todos={chatTodos} />}
          {/* Show consent banner if there's a pending consent request */}
          {pendingToolConsent && (
            <AgentConsentBanner
              consent={pendingToolConsent}
              queueTotal={consentsForThisChat.length}
              onDecision={(decision) =>
                decideConsent(pendingToolConsent, decision)
              }
              onClose={() => decideConsent(pendingToolConsent, "decline")}
            />
          )}
          {/* Show queued messages list */}
          {queuedMessages.length > 0 && (
            <QueuedMessagesList
              messages={queuedMessages}
              onEdit={handleEditQueuedMessage}
              onDelete={handleDeleteQueuedMessage}
              onMoveUp={handleMoveUp}
              onMoveDown={handleMoveDown}
              isStreaming={isStreaming}
              hasError={!!error}
              isPaused={isPaused}
              onPauseQueue={pauseQueue}
              onResumeQueue={resumeQueue}
            />
          )}
          {/* Show editing indicator when editing a queued message */}
          {editingQueuedMessageId && (
            <div className="border-b border-border p-2 bg-yellow-500/10 flex items-center justify-between">
              <span className="text-sm text-yellow-700 dark:text-yellow-400">
                در حال ویرایش پیام در صف
              </span>
              <button
                type="button"
                onClick={() => resetEditingState()}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                لغو
              </button>
            </div>
          )}
          {/* Only render ChatInputActions if proposal is loaded and no pending consent */}
          {!pendingToolConsent &&
            proposal &&
            proposalResult?.chatId === chatId && (
              <ChatInputActions
                proposal={proposal}
                onApprove={handleApprove}
                onReject={handleReject}
                isApprovable={
                  !isProposalLoading &&
                  !!proposal &&
                  !!messageId &&
                  !isApproving &&
                  !isRejecting &&
                  !isStreaming
                }
                isApproving={isApproving}
                isRejecting={isRejecting}
              />
            )}

          {userBudget && (
            <VisualEditingChangesDialog
              iframeRef={
                previewIframeRef
                  ? { current: previewIframeRef }
                  : { current: null }
              }
              onReset={() => {
                // Exit component selection mode and visual editing
                setSelectedComponents([]);
                sendPreviewIframeEvent({ type: "PICKER_DEACTIVATED" });
                setVisualEditingSelectedComponent(null);
                setCurrentComponentCoordinates(null);
                setPendingVisualChanges(new Map());
                refreshAppIframe();
              }}
            />
          )}

          <SelectedComponentsDisplay />

          {/* Apps referenced with @app: that stay readable for this chat */}
          <ReferencedAppsBar
            chatId={chatId}
            isEnabled={isLocalAgentBackedMode(selectedMode)}
            isStreaming={isStreaming}
          />

          {/* Use the AttachmentsList component */}
          <AttachmentsList
            attachments={attachments}
            onRemove={removeAttachment}
          />

          {/* Chat image generation strip */}
          <ChatImageGenerationStrip
            onGenerateImage={handleOpenImageGenerator}
          />

          {/* Use the DragDropOverlay component */}
          <DragDropOverlay isDraggingOver={isDraggingOver} />

          {/* Dialog for choosing attachment type */}
          <FileAttachmentTypeDialog
            pendingFiles={pendingFiles}
            onConfirm={confirmPendingFiles}
            onCancel={cancelPendingFiles}
          />

          <div className="flex items-end gap-1">
            <LexicalChatInput
              value={inputValue}
              onChange={setInputValue}
              onSubmit={handleSubmit}
              onPaste={handlePaste}
              placeholder={t("askcharehToBuild")}
              excludeCurrentApp={true}
              disableSendButton={disableSendButton}
              messageHistory={userMessageHistory}
            />
          </div>
          <div
            data-testid="chat-composer-toolbar"
            className="@container flex min-w-0 flex-nowrap items-center gap-1 border-t border-border/50 px-2 py-2"
          >
            <div className="flex shrink-0 items-center">
              <AuxiliaryActionsMenu
                onFileSelect={handleFileSelect}
                showTokenBar={showTokenBar}
                toggleShowTokenBar={toggleShowTokenBar}
                appId={appId ?? undefined}
                onGenerateImage={handleOpenImageGenerator}
              />
            </div>
            <div className="min-w-0 flex-1">
              <ChatInputControls />
            </div>
            <div className="flex shrink-0 items-center gap-1 border-s border-border/60 ps-1">
              {/* Voice-to-text button */}
              {
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={toggleRecording}
                        disabled={isTranscribing}
                        aria-label={
                          isRecording
                            ? t("stopRecording", "توقف ضبط")
                            : isTranscribing
                              ? t("transcribing", "Transcribing...")
                              : t("voiceToText", "Voice to text")
                        }
                        className={cn(
                          "inline-flex size-8 shrink-0 items-center justify-center text-muted-foreground rounded-lg transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-30",
                          isRecording &&
                            "text-red-500 hover:text-red-600 animate-pulse",
                          !isRecording &&
                            !isTranscribing &&
                            "hover:text-primary",
                        )}
                      />
                    }
                  >
                    {isTranscribing ? (
                      <Loader2 size={20} className="animate-spin" />
                    ) : isRecording ? (
                      <MicOff size={20} />
                    ) : (
                      <Mic size={20} />
                    )}
                  </TooltipTrigger>
                  <TooltipContent>
                    {isRecording
                      ? t("stopRecording", "توقف ضبط")
                      : isTranscribing
                        ? t("transcribing", "Transcribing...")
                        : t("voiceToText", "Voice to text")}
                  </TooltipContent>
                </Tooltip>
              }

              {isStreaming ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={handleCancel}
                        disabled={isCancellationRequested}
                        aria-label={
                          isCancellationRequested
                            ? t("stoppingGeneration", "در حال توقف…")
                            : t("cancelGeneration")
                        }
                        className={cn(
                          "inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-150",
                          isCancellationRequested
                            ? "text-amber-600 dark:text-amber-500 cursor-default"
                            : "text-muted-foreground hover:text-destructive cursor-pointer",
                        )}
                      />
                    }
                  >
                    {isCancellationRequested ? (
                      <Loader2 size={20} className="animate-spin" />
                    ) : (
                      <SquareIcon size={16} fill="currentColor" />
                    )}
                  </TooltipTrigger>
                  <TooltipContent>
                    {isCancellationRequested
                      ? t("stoppingGeneration", "در حال توقف…")
                      : t("cancelGeneration")}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={handleSubmit}
                        disabled={!hasComposerPayload || disableSendButton}
                        aria-label={t("sendMessage")}
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      />
                    }
                  >
                    <SendHorizontalIcon size={20} />
                  </TooltipTrigger>
                  <TooltipContent>{t("sendMessage")}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>
          {/* TokenBar is only displayed when showTokenBar is true */}
          {showTokenBar && <TokenBar chatId={chatId} />}
        </div>
      </div>

      {/* Image Generator Dialog */}
      <ImageGeneratorDialog
        open={imageGeneratorOpen}
        onOpenChange={setImageGeneratorOpen}
        defaultAppId={appId ?? undefined}
        source="chat"
      />
    </>
  );
}
