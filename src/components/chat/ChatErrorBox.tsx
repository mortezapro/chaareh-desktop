import { ipc } from "@/ipc/types";
import { useFreeAgentQuota } from "@/hooks/useFreeAgentQuota";
import { useFreeModelQuota } from "@/hooks/useFreeModelQuota";
import {
  X,
  ExternalLink as ExternalLinkIcon,
  MessageSquarePlus,
  ArrowRight,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { localizedErrorText } from "./chatErrorPresentation";

export function ChatErrorBox({
  onDismiss,
  error,
  ischarehProEnabled,
  onStartNewChat,
  onSwitchToBuildMode,
}: {
  onDismiss: () => void;
  error: string;
  ischarehProEnabled: boolean;
  onStartNewChat?: () => void;
  onSwitchToBuildMode?: () => void;
}) {
  const { t } = useTranslation("errors", { lng: "fa" });
  const fallbackPrefix = "Fallbacks=[{";
  const normalizedError = error.includes(fallbackPrefix)
    ? error.split(fallbackPrefix)[0]
    : error;
  const freeAgentQuotaError = parseFreeAgentQuotaError(normalizedError);
  const isFreeModelQuotaError =
    normalizedError.includes("chareh_free_model_quota_exceeded") ||
    normalizedError.includes("FREE_MODEL_QUOTA_EXCEEDED") ||
    normalizedError.includes("چاره Free has reached its daily limit.") ||
    normalizedError.includes("چاره Free limit");
  const { messagesLimit, resetTime } = useFreeAgentQuota();
  const {
    messagesLimit: freeModelMessagesLimit,
    resetTime: freeModelResetTime,
  } = useFreeModelQuota({ enabled: isFreeModelQuotaError });
  if (error.includes("doesn't have a free quota tier")) {
    return (
      <ChatErrorContainer onDismiss={onDismiss}>
        {t("chat.noFreeTier")}
      </ChatErrorContainer>
    );
  }

  // Keep provider rate-limit guidance concise and actionable.
  if (
    !ischarehProEnabled &&
    (error.includes("Resource has been exhausted") ||
      error.includes("https://ai.google.dev/gemini-api/docs/rate-limits") ||
      error.includes("Provider returned error"))
  ) {
    return (
      <ChatErrorContainer onDismiss={onDismiss}>
        <LocalizedChatError error={normalizedError} />
        <div className="mt-2 space-y-2 space-x-2">
          <ExternalLink href="https://chaareh.com">
            {t("chat.troubleshooting")}
          </ExternalLink>
        </div>
      </ChatErrorContainer>
    );
  }

  if (error.includes("LiteLLM Virtual Key expected")) {
    return (
      <ChatInfoContainer onDismiss={onDismiss}>
        <span>{t("chat.invalidKey")}</span>
      </ChatInfoContainer>
    );
  }
  if (ischarehProEnabled && error.includes("ExceededBudget:")) {
    return (
      <ChatInfoContainer onDismiss={onDismiss}>
        <span>{t("chat.creditsExhausted")}</span>
      </ChatInfoContainer>
    );
  }
  // This is a very long list of model fallbacks that clutters the error message.
  //
  // We are matching "Fallbacks=[{" and not just "Fallbacks=" because the fallback
  // model itself can error and we want to include the fallback model error in the error message.
  // Example: https://github.com/chareh-sh/chareh/issues/1849#issuecomment-3590685911
  if (error.includes(fallbackPrefix)) {
    error = normalizedError;
  }
  // Handle FREE_AGENT_QUOTA_EXCEEDED error (Basic Agent mode quota exceeded)
  if (freeAgentQuotaError) {
    const authoritativeResetTime = freeAgentQuotaError.resetTime ?? resetTime;
    const resetText =
      authoritativeResetTime &&
      Number.isFinite(new Date(authoritativeResetTime).getTime())
        ? t("chat.quotaReset", {
            time: new Intl.DateTimeFormat("fa", {
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "short",
            }).format(new Date(authoritativeResetTime)),
          })
        : "";

    return (
      <ChatErrorContainer onDismiss={onDismiss}>
        {t("chat.basicQuota", { count: messagesLimit })} {resetText}{" "}
        {onSwitchToBuildMode
          ? t("chat.switchGuidance")
          : t("chat.selectModelForBuild")}
        <div className="mt-2 flex flex-wrap gap-2">
          {onSwitchToBuildMode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSwitchToBuildMode}
              className="gap-1.5"
            >
              {t("chat.switchToBuild")}
              <ArrowRight size={16} />
            </Button>
          )}
        </div>
      </ChatErrorContainer>
    );
  }

  if (isFreeModelQuotaError) {
    const resetText =
      freeModelResetTime &&
      Number.isFinite(new Date(freeModelResetTime).getTime())
        ? t("chat.quotaReset", {
            time: new Intl.DateTimeFormat("fa", {
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "short",
            }).format(new Date(freeModelResetTime)),
          })
        : "";

    return (
      <ChatErrorContainer onDismiss={onDismiss}>
        <span>
          {t("chat.freeModelQuota", { count: freeModelMessagesLimit })}{" "}
          {resetText}
        </span>
      </ChatErrorContainer>
    );
  }

  return (
    <ChatErrorContainer onDismiss={onDismiss}>
      <div className="max-h-28 overflow-y-auto scrollbar-on-hover">
        <LocalizedChatError error={error} />
      </div>
      <div className="mt-2 space-y-2 space-x-2">
        {ischarehProEnabled && onStartNewChat && (
          <Tooltip>
            <TooltipTrigger
              onClick={onStartNewChat}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium shadow-sm focus:outline-none focus:ring-2 bg-blue-600 text-white hover:bg-blue-700 focus:ring-blue-500"
            >
              <span>{t("chat.newChat")}</span>
              <MessageSquarePlus size={18} />
            </TooltipTrigger>
            <TooltipContent>{t("chat.newChatTip")}</TooltipContent>
          </Tooltip>
        )}
        <ExternalLink href="https://chaareh.com">{t("chat.docs")}</ExternalLink>
      </div>
    </ChatErrorContainer>
  );
}

function LocalizedChatError({ error }: { error: string }) {
  return <p dir="rtl">{localizedErrorText(error)}</p>;
}

function parseFreeAgentQuotaError(
  error: string,
): { resetTime?: number | null } | null {
  try {
    const parsed: unknown = JSON.parse(error);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "FREE_AGENT_QUOTA_EXCEEDED"
    ) {
      const resetTime = "resetTime" in parsed ? parsed.resetTime : undefined;
      return {
        resetTime:
          typeof resetTime === "number" && Number.isFinite(resetTime)
            ? resetTime
            : null,
      };
    }
  } catch {
    // Fall through to the legacy string marker check below.
  }
  return error.includes("FREE_AGENT_QUOTA_EXCEEDED") ? {} : null;
}

function ExternalLink({
  href,
  children,
  icon,
}: {
  href: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  const baseClasses =
    "cursor-pointer inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2";
  const secondaryClasses =
    "text-muted-foreground hover:text-foreground hover:bg-muted focus:ring-ring";
  const iconElement = icon ?? <ExternalLinkIcon size={14} />;

  return (
    <a
      href={href}
      className={`${baseClasses} ${secondaryClasses}`}
      onClick={(event) => {
        event.preventDefault();
        void ipc.system.openExternalUrl(href);
      }}
    >
      <span>{children}</span>
      {iconElement}
    </a>
  );
}

function ChatErrorContainer({
  onDismiss,
  children,
}: {
  onDismiss: () => void;
  children: React.ReactNode | string;
}) {
  const { t } = useTranslation("errors", { lng: "fa" });
  return (
    <div
      data-testid="chat-error-box"
      dir="rtl"
      lang="fa"
      role="alert"
      className="relative mt-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 mx-2"
    >
      <button
        type="button"
        aria-label={t("chat.dismiss")}
        onClick={onDismiss}
        className="absolute top-2.5 left-2 p-1 hover:bg-red-100 rounded"
      >
        <X size={14} className="text-red-500" />
      </button>
      <div className="pl-6 text-xs leading-6">
        <div className="text-destructive text-wrap break-words">
          {typeof children === "string" ? (
            <ErrorMarkdown>{children}</ErrorMarkdown>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}

function ErrorMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ children: linkChildren, ...props }) => (
          <a
            {...props}
            onClick={(e) => {
              e.preventDefault();
              if (props.href) {
                ipc.system.openExternalUrl(props.href);
              }
            }}
            className="text-blue-500 hover:text-blue-700"
          >
            {linkChildren}
          </a>
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

function ChatInfoContainer({
  onDismiss,
  children,
}: {
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("errors", { lng: "fa" });
  return (
    <div
      dir="rtl"
      lang="fa"
      className="relative mt-2 bg-sky-50 border border-sky-200 rounded-md shadow-sm p-2 mx-4"
    >
      <button
        type="button"
        aria-label={t("chat.dismiss")}
        onClick={onDismiss}
        className="absolute top-2.5 left-2 p-1 hover:bg-sky-100 rounded"
      >
        <X size={14} className="text-sky-600" />
      </button>
      <div className="pl-8 py-1 text-sm">
        <div className="text-sky-800 text-wrap">{children}</div>
      </div>
    </div>
  );
}
