import React from "react";
import { CustomTagState } from "./stateTypes";
import { Database } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehStateIndicator,
} from "./charehCardPrimitives";

interface charehDatabaseSchemaProps {
  node: {
    properties: {
      state?: CustomTagState;
    };
  };
  children: React.ReactNode;
}

export function CharehDatabaseSchema({
  node,
  children,
}: charehDatabaseSchemaProps) {
  const { state } = node.properties;
  const isLoading = state === "pending";
  const content = typeof children === "string" ? children : "";

  return (
    <CharehCard state={state} accentColor="teal">
      <CharehCardHeader icon={<Database size={15} />} accentColor="teal">
        <CharehBadge color="teal">طرح پایگاه داده</CharehBadge>
        {isLoading && <CharehStateIndicator state="pending" />}
      </CharehCardHeader>
      {content && (
        <div className="px-3 pb-3">
          <div className="p-3 text-xs font-mono whitespace-pre-wrap max-h-60 overflow-y-auto bg-muted/20 rounded-lg">
            {content}
          </div>
        </div>
      )}
    </CharehCard>
  );
}
