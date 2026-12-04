import type React from "react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Zap } from "lucide-react";
import { CodeHighlight } from "./CodeHighlight";
import { CustomTagState } from "./stateTypes";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehExpandIcon,
  CharehStateIndicator,
  CharehDescription,
  CharehCardContent,
} from "./charehCardPrimitives";

interface charehEditProps {
  children?: ReactNode;
  node?: any;
  path?: string;
  description?: string;
}

export const CharehEdit: React.FC<charehEditProps> = ({
  children,
  node,
  path: pathProp,
  description: descriptionProp,
}) => {
  const [isContentVisible, setIsContentVisible] = useState(false);

  const path = pathProp || node?.properties?.path || "";
  const description = descriptionProp || node?.properties?.description || "";
  const state = node?.properties?.state as CustomTagState;
  const inProgress = state === "pending";
  const aborted = state === "aborted";

  const fileName = path ? path.split("/").pop() : "";

  return (
    <CharehCard
      state={state}
      accentColor="sky"
      onClick={() => setIsContentVisible(!isContentVisible)}
      isExpanded={isContentVisible}
    >
      <CharehCardHeader icon={<Zap size={15} />} accentColor="sky">
        <div className="min-w-0 truncate">
          {fileName && (
            <span className="font-medium text-sm text-foreground truncate block">
              {fileName}
            </span>
          )}
          {path && (
            <span className="text-[11px] text-muted-foreground truncate block">
              {path}
            </span>
          )}
        </div>
        {inProgress && (
          <CharehStateIndicator
            state="pending"
            pendingLabel="در حال ویرایش..."
          />
        )}
        {aborted && (
          <CharehStateIndicator state="aborted" abortedLabel="تکمیل نشد" />
        )}
        <div className="ml-auto flex items-center gap-1">
          <CharehBadge color="sky">ویرایش سریع</CharehBadge>
          <CharehExpandIcon isExpanded={isContentVisible} />
        </div>
      </CharehCardHeader>
      {description && (
        <CharehDescription>
          <span className={!isContentVisible ? "line-clamp-2" : undefined}>
            <span className="font-medium">خلاصه: </span>
            {description}
          </span>
        </CharehDescription>
      )}
      <CharehCardContent isExpanded={isContentVisible}>
        <div
          className="text-xs cursor-text"
          onClick={(e) => e.stopPropagation()}
        >
          <CodeHighlight className="language-typescript">
            {children}
          </CodeHighlight>
        </div>
      </CharehCardContent>
    </CharehCard>
  );
};
