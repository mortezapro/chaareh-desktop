import type React from "react";
import { useState, type ReactNode } from "react";
import { ScrollText } from "lucide-react";
import { CustomTagState } from "./stateTypes";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehStateIndicator,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehMcpToolSchemaProps {
  children?: ReactNode;
  node?: {
    // Comma-separated tool names whose signatures were requested.
    properties?: { tools?: string; state?: CustomTagState };
  };
}

export const CharehMcpToolSchema: React.FC<charehMcpToolSchemaProps> = ({
  children,
  node,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const tools = node?.properties?.tools || "";
  const state = node?.properties?.state as CustomTagState;
  const inProgress = state === "pending";
  const resultText = typeof children === "string" ? children.trimEnd() : "";

  return (
    <CharehCard
      state={state}
      accentColor="indigo"
      onClick={() => setIsExpanded(!isExpanded)}
      isExpanded={isExpanded}
    >
      <CharehCardHeader icon={<ScrollText size={15} />} accentColor="indigo">
        <CharehBadge color="indigo">طرح ابزار MCP</CharehBadge>
        {!isExpanded && tools && (
          <span className="text-sm text-muted-foreground italic truncate min-w-0">
            {tools}
          </span>
        )}
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال بارگذاری طرح…"
          />
        )}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isExpanded} />
        </div>
      </CharehCardHeader>
      <CharehCardContent isExpanded={isExpanded}>
        <div className="text-sm text-muted-foreground space-y-2">
          {tools && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                ابزارها:
              </span>
              <div className="italic mt-0.5 text-foreground">{tools}</div>
            </div>
          )}
          {children && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                امضاها:
              </span>
              <pre className="mt-0.5 whitespace-pre-wrap font-mono text-xs text-foreground overflow-x-auto">
                {resultText || children}
              </pre>
            </div>
          )}
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
