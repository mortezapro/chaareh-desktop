import {
  ArrowUpIcon,
  FolderOpenIcon,
  XIcon,
  Mic,
  MicOff,
  Loader2,
} from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

import { useSettings } from "@/hooks/useSettings";
import { homeChatInputValueAtom, homeSelectedAppAtom } from "@/atoms/chatAtoms";
import { useAtom } from "jotai";
import { useCallback, useState } from "react";
import { useStreamChat } from "@/hooks/useStreamChat";
import { useAttachments } from "@/hooks/useAttachments";
import { AttachmentsList } from "./AttachmentsList";
import { DragDropOverlay } from "./DragDropOverlay";
import { FileAttachmentTypeDialog } from "./FileAttachmentTypeDialog";
import { HomeSubmitOptions } from "@/pages/home";
import { ChatInputControls } from "../ChatInputControls";
import { LexicalChatInput } from "./LexicalChatInput";
import { useChatModeToggle } from "@/hooks/useChatModeToggle";
import { useTypingPlaceholder } from "@/hooks/useTypingPlaceholder";
import { AuxiliaryActionsMenu } from "./AuxiliaryActionsMenu";
import { HomePlanModeMenuItem } from "./HomePlanModeMenuItem";
import { cn } from "@/lib/utils";
import { useLoadApps } from "@/hooks/useLoadApps";
import { AppSearchDialog } from "../AppSearchDialog";
import { useVoiceToText } from "@/hooks/useVoiceToText";
import { useUserBudgetInfo } from "@/hooks/useUserBudgetInfo";
import { showError } from "@/lib/toast";
import { useTranslation } from "react-i18next";
import {
  MANAGED_PROVIDER_ID,
  unsupportedManagedAttachments,
} from "@/shared/managed_attachment_capabilities";

export function HomeChatInput({
  onSubmit,
  disabled = false,
}: {
  onSubmit: (options?: HomeSubmitOptions) => boolean | Promise<boolean>;
  disabled?: boolean;
}) {
  const { t } = useTranslation("home");
  const [inputValue, setInputValue] = useAtom(homeChatInputValueAtom);
  const [selectedApp, setSelectedApp] = useAtom(homeSelectedAppAtom);
  const { settings } = useSettings();
  const { isStreaming } = useStreamChat({
    hasChatId: false,
  }); // eslint-disable-line @typescript-eslint/no-unused-vars
  useChatModeToggle();
  const { userBudget } = useUserBudgetInfo();
  const isProEnabled = !!userBudget && !!settings?.enablecharehPro;

  const handleTranscription = useCallback(
    (text: string) => {
      if (disabled) return;
      setInputValue((prev: string) => (prev.trim() ? prev + " " + text : text));
    },
    [disabled, setInputValue],
  );

  const { isRecording, isTranscribing, toggleRecording } = useVoiceToText({
    enabled: isProEnabled,
    onTranscription: handleTranscription,
    onError: (message) => showError(message),
  });

  const [appSearchOpen, setAppSearchOpen] = useState(false);
  const { apps, loading: appsLoading } = useLoadApps();
  const canSelectApp = !appsLoading && apps.length > 0;

  const typingText = useTypingPlaceholder([
    "یک فروشگاه آنلاین",
    "یک صفحهٔ معرفی",
    "یک لندینگ‌پیج",
  ]);
  const placeholder = selectedApp
    ? t("sendMessageTo", { name: selectedApp.name })
    : t("askcharehToBuild", { description: typingText ?? "" });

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
  } = useAttachments();

  const handleSelectApp = (appId: number) => {
    const app = apps.find((a) => a.id === appId);
    if (app) {
      setSelectedApp(app);
    }
    setAppSearchOpen(false);
  };

  // Custom submit function that wraps the provided onSubmit
  const handleCustomSubmit = async () => {
    if (
      (!inputValue.trim() && attachments.length === 0) ||
      isStreaming ||
      disabled ||
      pendingFiles
    ) {
      return;
    }

    if (isRecording) {
      await toggleRecording();
    }
    if (
      settings?.selectedModel?.provider === MANAGED_PROVIDER_ID &&
      (unsupportedManagedAttachments(
        attachments.map(({ file, type }) => ({
          name: file.name,
          type: file.type,
          attachmentType: type,
        })),
      ).length ||
        /@media:/.test(inputValue))
    ) {
      showError(t("taskExperience.attachmentUnsupported", { ns: "chat" }));
      return;
    }

    // Call the parent's onSubmit handler with attachments and selected app
    const didSubmit = await onSubmit({
      attachments,
      selectedApp: selectedApp ?? undefined,
    });

    if (!didSubmit) {
      return;
    }

    // The first-prompt saga owns clearing the snapshotted editing buffer and
    // recording submission analytics at the actual prompt-dispatch commit.
  };

  if (!settings) {
    return null; // Or loading state
  }

  return (
    <>
      <div className="p-4" data-testid="home-chat-input-container">
        <div
          aria-disabled={disabled}
          inert={disabled}
          className={cn(
            "desktop-composer relative flex flex-col border border-border rounded-2xl bg-(--background-lighter) transition-colors duration-200",
            "hover:border-primary/30",
            "focus-within:border-primary/30 focus-within:ring-1 focus-within:ring-primary/20",
            isDraggingOver && "ring-2 ring-blue-500 border-blue-500",
            disabled && "pointer-events-none opacity-70",
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {/* Attachments list */}
          <AttachmentsList
            attachments={attachments}
            onRemove={removeAttachment}
          />

          {/* Drag and drop overlay */}
          <DragDropOverlay isDraggingOver={isDraggingOver} />

          {/* Dialog for choosing attachment type */}
          <FileAttachmentTypeDialog
            pendingFiles={pendingFiles}
            onConfirm={confirmPendingFiles}
            onCancel={cancelPendingFiles}
          />

          <div className="desktop-composer-editor">
            <LexicalChatInput
              value={inputValue}
              onChange={setInputValue}
              onSubmit={handleCustomSubmit}
              onPaste={handlePaste}
              placeholder={placeholder}
              disabled={isStreaming || disabled}
              excludeCurrentApp={false}
              disableSendButton={false}
              messageHistory={[]}
            />
          </div>
          <div className="desktop-composer-toolbar">
            <div className="desktop-composer-actions">
              {/* Voice-to-text button */}
              {isProEnabled ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={toggleRecording}
                        disabled={disabled || isTranscribing}
                        aria-label={
                          isRecording
                            ? "توقف ضبط"
                            : isTranscribing
                              ? "در حال تبدیل گفتار…"
                              : "تبدیل گفتار به متن"
                        }
                        className={cn(
                          "px-2 py-2 mb-0.5 text-muted-foreground rounded-lg transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-30",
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
                      ? "توقف ضبط"
                      : isTranscribing
                        ? "در حال تبدیل گفتار…"
                        : "تبدیل گفتار به متن"}
                  </TooltipContent>
                </Tooltip>
              ) : null}

              {!isStreaming && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={handleCustomSubmit}
                        disabled={
                          disabled ||
                          (!inputValue.trim() && attachments.length === 0)
                        }
                        aria-label={t("sendMessage")}
                        className="desktop-composer-submit"
                      />
                    }
                  >
                    <ArrowUpIcon size={18} />
                  </TooltipTrigger>
                  <TooltipContent>{t("sendMessage")}</TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="desktop-composer-controls">
              <AuxiliaryActionsMenu
                submenuSide="left"
                onFileSelect={handleFileSelect}
                additionalItems={<HomePlanModeMenuItem />}
              />
              <ChatInputControls showMode={false} />
              {canSelectApp && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        onClick={() => {
                          if (!disabled) setAppSearchOpen(true);
                        }}
                        disabled={disabled}
                        className={cn(
                          "cursor-pointer px-2 py-1 ml-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1",
                          selectedApp
                            ? "bg-primary/10 text-primary hover:bg-primary/15"
                            : "text-foreground/80 hover:text-foreground hover:bg-muted/60",
                        )}
                        data-testid="home-app-selector"
                      />
                    }
                  >
                    <FolderOpenIcon size={14} />
                    <span className="truncate max-w-[150px]">
                      {selectedApp ? selectedApp.name : t("noAppSelected")}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    {selectedApp ? "عوض‌کردن پروژه" : "انتخاب پروژه"}
                  </TooltipContent>
                </Tooltip>
              )}
              {canSelectApp && selectedApp && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setSelectedApp(null)}
                  className="hover:bg-primary/20 rounded-sm p-0.5 transition-colors"
                  aria-label={t("deselectApp")}
                  data-testid="home-app-selector-clear"
                >
                  <XIcon size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {appSearchOpen && canSelectApp && (
        <AppSearchDialog
          open={appSearchOpen}
          onOpenChange={setAppSearchOpen}
          onSelectApp={handleSelectApp}
          disableShortcut
          allApps={apps.map((a) => ({
            id: a.id,
            name: a.name,
            createdAt: a.createdAt,
            matchedChatTitle: null,
            matchedChatMessage: null,
          }))}
        />
      )}
    </>
  );
}
