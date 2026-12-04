import type React from "react";
import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehFilePath,
  CharehDescription,
} from "./charehCardPrimitives";
import { CustomTagState } from "./stateTypes";

interface charehDeleteProps {
  children?: ReactNode;
  node?: any;
  path?: string;
}

export const CharehDelete: React.FC<charehDeleteProps> = ({
  children,
  node,
  path: pathProp,
}) => {
  const path = pathProp || node?.properties?.path || "";
  const state = node?.properties?.state as CustomTagState;
  const fileName = path ? path.split("/").pop() : "";

  return (
    <CharehCard accentColor="red" state={state}>
      <CharehCardHeader icon={<Trash2 size={15} />} accentColor="red">
        {fileName && (
          <span className="font-medium text-sm text-foreground truncate">
            {fileName}
          </span>
        )}
        <CharehBadge color="red">حذف</CharehBadge>
      </CharehCardHeader>
      <CharehFilePath path={path} />
      {children && <CharehDescription>{children}</CharehDescription>}
    </CharehCard>
  );
};
