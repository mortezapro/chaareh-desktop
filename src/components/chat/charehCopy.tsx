import type React from "react";
import type { ReactNode } from "react";
import { Copy } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehFilePath,
  CharehDescription,
  CharehStateIndicator,
} from "./charehCardPrimitives";
import { CustomTagState } from "./stateTypes";

interface charehCopyProps {
  children?: ReactNode;
  node?: any;
}

export const CharehCopy: React.FC<charehCopyProps> = ({ children, node }) => {
  const from = node?.properties?.from || "";
  const to = node?.properties?.to || "";
  const description = node?.properties?.description || "";
  const state = node?.properties?.state as CustomTagState;

  const toFileName = to ? to.split("/").pop() : "";
  // Hide the "From" line for temp attachment paths (absolute paths) since they
  // show cryptic hash filenames that mean nothing to the user.
  const isTempAttachment =
    /^(\/|[A-Za-z]:\\)/.test(from) || from.includes(".chareh/media/");

  return (
    <CharehCard accentColor="teal" state={state}>
      <CharehCardHeader icon={<Copy size={15} />} accentColor="teal">
        {toFileName && (
          <span className="font-medium text-sm text-foreground truncate">
            {toFileName}
          </span>
        )}
        <CharehBadge color="teal">کپی</CharehBadge>
        <span className="ml-auto">
          {state === "pending" && (
            <CharehStateIndicator
              state="pending"
              pendingLabel="در حال کپی..."
            />
          )}
          {state === "aborted" && (
            <CharehStateIndicator state="aborted" abortedLabel="تکمیل نشد" />
          )}
          {state === "finished" && (
            <CharehStateIndicator state="finished" finishedLabel="کپی شد" />
          )}
        </span>
      </CharehCardHeader>
      {from && !isTempAttachment && <CharehFilePath path={`From: ${from}`} />}
      {to && <CharehFilePath path={`To: ${to}`} />}
      {description && <CharehDescription>{description}</CharehDescription>}
      {children && <CharehDescription>{children}</CharehDescription>}
    </CharehCard>
  );
};
