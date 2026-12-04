import React from "react";
import { Server } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
  CharehStateIndicator,
} from "./charehCardPrimitives";
import { CustomTagState } from "./stateTypes";

interface charehEnableNitroProps {
  state?: CustomTagState;
}

export const CharehEnableNitro: React.FC<charehEnableNitroProps> = ({
  state,
}) => {
  const isPending = state === "pending";
  const isAborted = state === "aborted";
  const headline = isPending
    ? "در حال افزودن لایهٔ سرور نیترو"
    : isAborted
      ? "راه‌اندازی لایهٔ سرور نیترو لغو شد"
      : "لایهٔ سرور نیترو افزوده شد";
  return (
    <CharehCard accentColor="emerald" state={state}>
      <CharehCardHeader icon={<Server size={15} />} accentColor="emerald">
        <CharehBadge color="emerald">لایهٔ سرور</CharehBadge>
        <span className="text-sm font-medium text-foreground">{headline}</span>
        {state && (
          <CharehStateIndicator state={state} abortedLabel="تکمیل نشد" />
        )}
      </CharehCardHeader>
      {!isPending && !isAborted && (
        <div className="px-3 pb-3">
          <p className="text-xs text-muted-foreground leading-snug">
            API routes can now live under{" "}
            <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-muted">
              server/routes/api/
            </code>
          </p>
        </div>
      )}
    </CharehCard>
  );
};
