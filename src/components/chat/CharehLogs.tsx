import type React from "react";
import type { ReactNode } from "react";
import { useState } from "react";
import { FileText } from "lucide-react";
import { CodeHighlight } from "./CodeHighlight";
import { CustomTagState } from "./stateTypes";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehStateIndicator,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehLogsProps {
  children?: ReactNode;
  node?: any;
}

export const CharehLogs: React.FC<charehLogsProps> = ({ children, node }) => {
  const [isContentVisible, setIsContentVisible] = useState(false);

  const state = node?.properties?.state as CustomTagState;
  const inProgress = state === "pending";
  const aborted = state === "aborted";

  const logCount = node?.properties?.count || "";
  const hasResults = !!logCount;

  const logType = node?.properties?.type || "all";
  const logLevel = node?.properties?.level || "all";
  const filters: string[] = [];
  if (logType !== "all") filters.push(`type: ${logType}`);
  if (logLevel !== "all") filters.push(`level: ${logLevel}`);
  const filterDesc = filters.length > 0 ? ` (${filters.join(", ")})` : "";

  const displayText = `در حال خواندن ${hasResults ? `${logCount} ` : ""}گزارش${filterDesc}`;

  return (
    <CharehCard
      state={state}
      accentColor="slate"
      isExpanded={isContentVisible}
      onClick={() => setIsContentVisible(!isContentVisible)}
    >
      <CharehCardHeader icon={<FileText size={15} />} accentColor="slate">
        <CharehBadge color="slate">گزارش‌ها</CharehBadge>
        <span className="font-medium text-sm text-foreground truncate">
          {displayText}
        </span>
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال خواندن..."
          />
        )}
        {aborted && (
          <CharehStateIndicator state="aborted" abortedLabel="تکمیل نشد" />
        )}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isContentVisible} />
        </div>
      </CharehCardHeader>
      <CharehCardContent isExpanded={isContentVisible}>
        <div className="text-xs">
          <CodeHighlight className="language-log">{children}</CodeHighlight>
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
