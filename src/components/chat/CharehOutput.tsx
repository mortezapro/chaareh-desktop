import React, { useState } from "react";
import { localizedErrorText } from "./chatErrorPresentation";
import { AlertTriangle, XCircle, Sparkles } from "lucide-react";
import { useAtomValue } from "jotai";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";
import { useStreamChat } from "@/hooks/useStreamChat";
import { useChatStreamState } from "@/hooks/useChatStream";
import { isStreamActive } from "@/chat_stream/transition";
import { CopyErrorMessage } from "@/components/CopyErrorMessage";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehOutputProps {
  type: "error" | "warning";
  message?: string;
  children?: React.ReactNode;
}

export const CharehOutput: React.FC<charehOutputProps> = ({
  type,
  message,
  children,
}) => {
  const [isContentVisible, setIsContentVisible] = useState(false);
  const selectedChatId = useAtomValue(selectedChatIdAtom);
  const streamState = useChatStreamState(selectedChatId ?? undefined) ?? {
    type: "idle",
  };
  const isStreaming = isStreamActive(streamState);
  const { streamMessage } = useStreamChat();

  // If the type is not warning, it is an error (in case LLM gives a weird "type")
  const isError = type !== "warning";
  const accentColor = isError ? "red" : "amber";
  const icon = isError ? <XCircle size={15} /> : <AlertTriangle size={15} />;
  const label = isError ? "خطا" : "هشدار";

  const handleAIFix = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (message && selectedChatId) {
      streamMessage({
        prompt: `Fix the error: ${message}`,
        chatId: selectedChatId,
      });
    }
  };

  return (
    <CharehCard
      showAccent
      accentColor={accentColor}
      onClick={() => setIsContentVisible(!isContentVisible)}
      isExpanded={isContentVisible}
    >
      <CharehCardHeader icon={icon} accentColor={accentColor}>
        <CharehBadge color={accentColor}>{label}</CharehBadge>
        {message && (
          <span className="text-sm text-foreground truncate">
            {isError
              ? localizedErrorText(message)
              : message.slice(0, isContentVisible ? undefined : 100)}
          </span>
        )}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isContentVisible} />
        </div>
      </CharehCardHeader>

      {/* Content area */}
      <CharehCardContent isExpanded={isContentVisible}>
        {children && (
          <div className="text-sm text-muted-foreground mb-3">
            {isError
              ? localizedErrorText(
                  typeof children === "string" ? children : (message ?? ""),
                )
              : children}
          </div>
        )}
      </CharehCardContent>

      {/* Action buttons at the bottom - always visible for errors */}
      {isError && message && (
        <div className="px-3 pb-2 flex justify-end gap-2">
          <CopyErrorMessage
            errorMessage={children ? `${message}\n${children}` : message}
          />
          {!isStreaming && (
            <button
              onClick={handleAIFix}
              className="cursor-pointer flex items-center justify-center bg-red-600 hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-800 text-white rounded-md text-xs px-2.5 py-1 h-6 transition-colors"
            >
              <Sparkles size={13} className="mr-1" />
              <span>رفع با هوش مصنوعی</span>
            </button>
          )}
        </div>
      )}
    </CharehCard>
  );
};
