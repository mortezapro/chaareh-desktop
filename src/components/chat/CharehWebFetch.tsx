import type { FC, ReactNode } from "react";
import { Globe } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehStateIndicator,
} from "./charehCardPrimitives";
import { CustomTagState } from "./stateTypes";

interface charehWebFetchProps {
  children?: ReactNode;
  node?: {
    properties: {
      state?: CustomTagState;
    };
  };
}

export const CharehWebFetch: FC<charehWebFetchProps> = ({ children, node }) => {
  const state = node?.properties?.state as CustomTagState;

  return (
    <CharehCard state={state} accentColor="blue">
      <CharehCardHeader icon={<Globe size={15} />} accentColor="blue">
        <CharehBadge color="blue">دریافت از وب</CharehBadge>
        {state && (
          <CharehStateIndicator
            state={state}
            pendingLabel="در حال دریافت..."
            finishedLabel="انجام شد"
            abortedLabel="لغو شد"
          />
        )}
      </CharehCardHeader>
      {children && (
        <div className="px-3 pb-2 text-sm italic text-muted-foreground">
          {children}
        </div>
      )}
    </CharehCard>
  );
};
