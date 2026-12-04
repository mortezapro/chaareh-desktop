import type React from "react";
import { useState, type ReactNode } from "react";
import { FileCode } from "lucide-react";
import { CustomTagState } from "./stateTypes";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehStateIndicator,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehCodeSearchProps {
  children?: ReactNode;
  node?: {
    properties?: { query?: string; state?: CustomTagState; appName?: string };
  };
}

export const CharehCodeSearch: React.FC<charehCodeSearchProps> = ({
  children,
  node,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const query =
    node?.properties?.query || (typeof children === "string" ? children : "");
  const state = node?.properties?.state as CustomTagState;
  const appName = node?.properties?.appName || "";
  const inProgress = state === "pending";

  return (
    <CharehCard
      state={state}
      accentColor="indigo"
      onClick={() => setIsExpanded(!isExpanded)}
      isExpanded={isExpanded}
    >
      <CharehCardHeader icon={<FileCode size={15} />} accentColor="indigo">
        <CharehBadge color="indigo">جست‌وجوی کد</CharehBadge>
        {appName && <CharehBadge color="sky">{appName}</CharehBadge>}
        {!isExpanded && query && (
          <span className="text-sm text-muted-foreground italic truncate">
            {query}
          </span>
        )}
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال جست‌وجو..."
          />
        )}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isExpanded} />
        </div>
      </CharehCardHeader>
      <CharehCardContent isExpanded={isExpanded}>
        <div className="text-sm text-muted-foreground space-y-2">
          {query && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                پرس‌وجو:
              </span>
              <div className="italic mt-0.5 text-foreground">{query}</div>
            </div>
          )}
          {children && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                نتایج:
              </span>
              <div className="mt-0.5 whitespace-pre-wrap font-mono text-xs text-foreground">
                {children}
              </div>
            </div>
          )}
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
