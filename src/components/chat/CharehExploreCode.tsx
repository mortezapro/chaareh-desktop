import type React from "react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { ScanSearch } from "lucide-react";
import { CodeHighlight } from "./CodeHighlight";
import { CustomTagState } from "./stateTypes";
import {
  CharehBadge,
  CharehCard,
  CharehCardContent,
  CharehCardHeader,
  CharehExpandIcon,
  CharehStateIndicator,
} from "./charehCardPrimitives";

interface charehExploreCodeProps {
  children?: ReactNode;
  node?: {
    properties?: {
      state?: CustomTagState;
      query?: string;
      appName?: string;
      files?: string;
      symbols?: string;
      indexMs?: string;
      searchMs?: string;
      truncated?: string;
    };
  };
}

export const CharehExploreCode: React.FC<charehExploreCodeProps> = ({
  children,
  node,
}) => {
  const state = node?.properties?.state as CustomTagState;
  const inProgress = state === "pending";
  const [isContentVisible, setIsContentVisible] = useState(inProgress);

  useEffect(() => {
    if (!inProgress && isContentVisible) {
      setIsContentVisible(false);
    }
  }, [inProgress]);
  const aborted = state === "aborted";
  const errored = state === "error";
  const query = node?.properties?.query || "";
  const appName = node?.properties?.appName || "";
  const files = node?.properties?.files || "";
  const symbols = node?.properties?.symbols || "";
  const indexMs = node?.properties?.indexMs || "";
  const searchMs = node?.properties?.searchMs || "";
  const truncated = node?.properties?.truncated === "true";

  const resultSummary =
    files || symbols
      ? `${files || "0"} file${files === "1" ? "" : "s"}, ${symbols || "0"} symbol${symbols === "1" ? "" : "s"}`
      : "";
  const timing =
    indexMs || searchMs
      ? `${indexMs || "0"}ms index, ${searchMs || "0"}ms search`
      : "";

  return (
    <CharehCard
      state={state}
      accentColor="teal"
      onClick={() => setIsContentVisible(!isContentVisible)}
      isExpanded={isContentVisible}
      data-testid="chareh-explore-code"
    >
      <CharehCardHeader icon={<ScanSearch size={15} />} accentColor="teal">
        <CharehBadge color="teal">کد</CharehBadge>
        {appName && <CharehBadge color="sky">{appName}</CharehBadge>}
        <span className="font-medium text-sm text-foreground truncate">
          {query ? `"${query}"` : "کاوش کد"}
        </span>
        {resultSummary && (
          <span className="text-xs text-muted-foreground shrink-0">
            ({resultSummary}
            {truncated ? ", truncated" : ""})
          </span>
        )}
        {timing && (
          <span className="text-xs text-muted-foreground shrink-0">
            {timing}
          </span>
        )}
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال بررسی..."
          />
        )}
        {aborted && (
          <CharehStateIndicator state="aborted" abortedLabel="تکمیل نشد" />
        )}
        {errored && <CharehStateIndicator state="error" errorLabel="ناموفق" />}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isContentVisible} />
        </div>
      </CharehCardHeader>
      <CharehCardContent isExpanded={isContentVisible}>
        <div className="text-xs" onClick={(e) => e.stopPropagation()}>
          <CodeHighlight className="language-markdown">
            {children}
          </CodeHighlight>
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
