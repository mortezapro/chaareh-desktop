import React, { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  useAgentTools,
  type AgentToolName,
  type AgentTool,
} from "@/hooks/useAgentTools";
import { Loader2, ChevronRight } from "lucide-react";
import { AgentToolConsent } from "@/lib/schemas";
import { useTranslation } from "react-i18next";

export function AgentToolsSettings() {
  const { tools, isLoading, setConsent } = useAgentTools();
  const { t } = useTranslation("settings");
  const [showAutoApproved, setShowAutoApproved] = useState(false);

  const handleConsentChange = (
    toolName: AgentToolName,
    consent: AgentToolConsent,
  ) => {
    setConsent({ toolName, consent });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const autoApprovedTools =
    tools?.filter((t: AgentTool) => t.isAllowedByDefault) || [];
  const requiresApprovalTools =
    tools?.filter((t: AgentTool) => !t.isAllowedByDefault) || [];

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {t("agentPermissions.description")}
      </p>

      {/* Requires approval tools */}
      <div className="space-y-2">
        {requiresApprovalTools.map((tool: AgentTool) => (
          <ToolConsentRow
            key={tool.name}
            name={tool.name}
            description={tool.description}
            consent={tool.consent}
            onConsentChange={(consent) =>
              handleConsentChange(tool.name as AgentToolName, consent)
            }
          />
        ))}
      </div>

      {/* Auto-approved tools (collapsed by default) */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setShowAutoApproved(!showAutoApproved)}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronRight
            className={`size-4 transition-transform ${showAutoApproved ? "rotate-90" : ""}`}
          />
          <span>
            {t("agentPermissions.defaultAllowedTools", {
              count: autoApprovedTools.length,
            })}
          </span>
        </button>
        {showAutoApproved && (
          <div className="space-y-2 pl-6">
            {autoApprovedTools.map((tool: AgentTool) => (
              <ToolConsentRow
                key={tool.name}
                name={tool.name}
                description={tool.description}
                consent={tool.consent}
                onConsentChange={(consent) =>
                  handleConsentChange(tool.name as AgentToolName, consent)
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ToolConsentRow({
  name,
  description,
  consent,
  onConsentChange,
}: {
  name: string;
  description: string;
  consent: AgentToolConsent;
  onConsentChange: (consent: AgentToolConsent) => void;
}) {
  const { t, i18n } = useTranslation("settings");
  const toolTranslations = {
    add_dependency: [
      "نصب وابستگی‌ها",
      "نصب یا به‌روزرسانی بسته‌های موردنیاز پروژه.",
    ],
    reinstall_and_restart_app: [
      "نصب مجدد و راه‌اندازی برنامه",
      "حذف وابستگی‌های نصب‌شده، نصب مجدد آن‌ها و راه‌اندازی دوبارهٔ برنامه.",
    ],
    execute_sql: [
      "اجرای دستور پایگاه داده",
      "اجرای دستور SQL روی پایگاه دادهٔ متصل به پروژه.",
    ],
    web_search: ["جست‌وجوی وب", "جست‌وجوی اطلاعات در اینترنت."],
    web_crawl: ["خواندن صفحهٔ وب", "دریافت و خواندن محتوای یک صفحهٔ وب."],
  };
  const translation = i18n.language.startsWith("fa")
    ? toolTranslations[name as keyof typeof toolTranslations]
    : undefined;
  const consentLabels: Record<AgentToolConsent, string> = {
    ask: t("agentPermissions.ask"),
    always: t("agentPermissions.alwaysAllow"),
    never: t("agentPermissions.neverAllow"),
  };
  return (
    <div className="border rounded p-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className={translation ? "text-sm" : "font-mono text-sm"}>
            {translation?.[0] ?? name}
          </div>
          <div className="text-xs text-muted-foreground truncate">
            {translation?.[1] ?? description?.slice(0, 100)}{" "}
            {!translation && description?.length > 100 && "..."}
          </div>
        </div>
        <Select
          value={consent}
          onValueChange={(v) => {
            if (v !== null) onConsentChange(v as AgentToolConsent);
          }}
        >
          <SelectTrigger className="w-[140px] h-8">
            <SelectValue>{consentLabels[consent]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ask">{t("agentPermissions.ask")}</SelectItem>
            <SelectItem value="always">
              {t("agentPermissions.alwaysAllow")}
            </SelectItem>
            <SelectItem value="never">
              {t("agentPermissions.neverAllow")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
