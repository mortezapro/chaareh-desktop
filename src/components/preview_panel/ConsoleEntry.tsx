import {
  MessageSquare,
  Info,
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useSetAtom } from "jotai";
import { chatInputValueAtom } from "@/atoms/chatAtoms";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { useTranslation } from "react-i18next";

interface ConsoleEntryProps {
  type: "server" | "client" | "edge-function" | "network-requests";
  level: "info" | "warn" | "error";
  timestamp: number;
  message: string;
  sourceName?: string;
  runtimeBoundary?: "start" | "restart" | "rebuild";
  typeFilter?: string;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

const formatTimestamp = (timestamp: number) => {
  const date = new Date(timestamp);
  return date.toLocaleTimeString("en-US", { hour12: false });
};

const MAX_MESSAGE_LENGTH = 300;

export const ConsoleEntryComponent = (props: ConsoleEntryProps) => {
  const {
    timestamp,
    message,
    sourceName,
    runtimeBoundary,
    level,
    type,
    typeFilter,
    isExpanded = false,
    onToggleExpand,
  } = props;
  const { t } = useTranslation(["home", "common"]);
  const setChatInput = useSetAtom(chatInputValueAtom);

  if (runtimeBoundary) {
    return (
      <div
        dir="ltr"
        data-testid="runtime-boundary"
        className="flex items-center gap-3 py-3 text-[10px] text-muted-foreground"
      >
        <div className="h-px flex-1 bg-border" />
        <span title={new Date(timestamp).toLocaleString()}>
          {formatTimestamp(timestamp)} · {message}
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>
    );
  }

  const isTruncated = message.length > MAX_MESSAGE_LENGTH;
  const displayMessage =
    isTruncated && !isExpanded
      ? message.slice(0, MAX_MESSAGE_LENGTH) + "..."
      : message;

  const handleSendToChat = () => {
    const time = new Date(timestamp).toLocaleTimeString("en-US", {
      hour12: false,
    });

    const prefix = sourceName ? `[${sourceName}]` : "";
    const formattedLog = `[${time}] ${level.toUpperCase()} ${prefix}: ${message}`;

    setChatInput((prev) => `${prev}\n\`\`\`\n${formattedLog}\n\`\`\``);
  };

  // Determine styling based on log level
  const getBackgroundClass = () => {
    if (level === "error") {
      return "border-l-red-500 bg-red-500/5 hover:bg-red-500/10";
    }
    if (level === "warn") {
      return "border-l-amber-500 bg-amber-500/5 hover:bg-amber-500/10";
    }
    return "border-l-sky-500/50 bg-muted/25 hover:bg-muted/60";
  };

  return (
    <div
      dir="ltr"
      data-testid="console-entry"
      className={`relative my-1 rounded-md border border-border/50 border-l-2 py-2 pl-2.5 pr-9 text-left font-mono text-xs leading-5 transition-colors group ${getBackgroundClass()}`}
    >
      <div className="flex items-start gap-2">
        {level === "info" && (
          <Info size={14} className="mt-0.5 shrink-0 text-sky-500" />
        )}
        {level === "error" && (
          <AlertCircle size={14} className="text-red-500 shrink-0 mt-0.5" />
        )}
        {level === "warn" && (
          <AlertTriangle
            size={14}
            className="text-yellow-500 shrink-0 mt-0.5"
          />
        )}
        <span
          className="text-muted-foreground/70 shrink-0 text-[10px] tabular-nums"
          title={new Date(timestamp).toLocaleString()}
        >
          {formatTimestamp(timestamp)}
        </span>
        <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {sourceName && (
            <span className="inline-block max-w-full align-middle text-muted-foreground text-[10px] px-1.5 py-0.5 mr-2 bg-muted rounded border border-border/60">
              {sourceName}
            </span>
          )}
          {typeFilter == "all" && type && (
            <span className="inline-block align-middle text-sky-700 dark:text-sky-300 text-[10px] px-1.5 py-0.5 mr-2 bg-sky-500/10 rounded">
              {type}
            </span>
          )}
          <span className="[unicode-bidi:plaintext]">{displayMessage}</span>
          {isTruncated && (
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={onToggleExpand}
              className="ml-2 text-blue-500 hover:text-blue-600 dark:text-blue-400 dark:hover:text-blue-300 inline-flex items-center gap-1 text-xs"
            >
              {isExpanded ? (
                <>
                  {t("common:showLess")} <ChevronUp size={12} />
                </>
              ) : (
                <>
                  {t("common:showMore")} <ChevronDown size={12} />
                </>
              )}
            </button>
          )}
        </span>
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={t("home:preview.sendToChat")}
              onClick={handleSendToChat}
              className="absolute top-2 right-1 opacity-50 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity p-1.5 hover:bg-muted rounded-md focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="send-to-chat"
            />
          }
        >
          <MessageSquare size={12} className="text-gray-500" />
        </TooltipTrigger>
        <TooltipContent>{t("home:preview.sendToChat")}</TooltipContent>
      </Tooltip>
    </div>
  );
};
