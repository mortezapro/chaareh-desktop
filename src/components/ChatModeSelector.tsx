import { Bot } from "lucide-react";
import { useTranslation } from "react-i18next";

export function ChatModeSelector() {
  const { t } = useTranslation("chat");

  return (
    <div
      data-testid="chat-mode-selector"
      aria-label={`حالت گفت‌وگو: ${t("chatMode.agentV2")}`}
      title={t("chatMode.agentV2")}
      className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-0 text-xs font-medium text-foreground/80"
    >
      <Bot size={14} />
      <span className="hidden @min-[480px]:inline">
        {t("chatMode.agentV2")}
      </span>
    </div>
  );
}
