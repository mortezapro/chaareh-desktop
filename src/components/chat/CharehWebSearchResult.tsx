import React, { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { VanillaMarkdownParser } from "./charehMarkdownParser";
import { CustomTagState } from "./stateTypes";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehStateIndicator,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehWebSearchResultProps {
  node?: any;
  children?: React.ReactNode;
}

export const CharehWebSearchResult: React.FC<charehWebSearchResultProps> = ({
  children,
  node,
}) => {
  const state = node?.properties?.state as CustomTagState;
  const inProgress = state === "pending";
  const [isExpanded, setIsExpanded] = useState(inProgress);

  useEffect(() => {
    if (!inProgress && isExpanded) {
      setIsExpanded(false);
    }
  }, [inProgress]);

  return (
    <CharehCard
      state={state}
      accentColor="blue"
      onClick={() => setIsExpanded(!isExpanded)}
      isExpanded={isExpanded}
    >
      <CharehCardHeader icon={<Globe size={15} />} accentColor="blue">
        <CharehBadge color="blue">نتیجهٔ جست‌وجوی وب</CharehBadge>
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال بارگذاری…"
          />
        )}
        <div className="ml-auto">
          <CharehExpandIcon isExpanded={isExpanded} />
        </div>
      </CharehCardHeader>
      <CharehCardContent isExpanded={isExpanded}>
        <div className="text-sm text-muted-foreground">
          {typeof children === "string" ? (
            <VanillaMarkdownParser content={children} />
          ) : (
            children
          )}
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
