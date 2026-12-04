import type React from "react";
import type { ReactNode } from "react";
import { FileEdit } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehFilePath,
  CharehDescription,
} from "./charehCardPrimitives";
import { CustomTagState } from "./stateTypes";

interface charehRenameProps {
  children?: ReactNode;
  node?: any;
  from?: string;
  to?: string;
}

export const CharehRename: React.FC<charehRenameProps> = ({
  children,
  node,
  from: fromProp,
  to: toProp,
}) => {
  const from = fromProp || node?.properties?.from || "";
  const to = toProp || node?.properties?.to || "";
  const state = node?.properties?.state as CustomTagState;

  const fromFileName = from ? from.split("/").pop() : "";
  const toFileName = to ? to.split("/").pop() : "";

  const displayTitle =
    fromFileName && toFileName
      ? `${fromFileName} → ${toFileName}`
      : fromFileName || toFileName || "";

  return (
    <CharehCard accentColor="amber" state={state}>
      <CharehCardHeader icon={<FileEdit size={15} />} accentColor="amber">
        {displayTitle && (
          <span className="font-medium text-sm text-foreground truncate">
            {displayTitle}
          </span>
        )}
        <CharehBadge color="amber">تغییر نام</CharehBadge>
      </CharehCardHeader>
      {from && <CharehFilePath path={`From: ${from}`} />}
      {to && <CharehFilePath path={`To: ${to}`} />}
      {children && <CharehDescription>{children}</CharehDescription>}
    </CharehCard>
  );
};
