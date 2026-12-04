import type React from "react";
import type { ReactNode } from "react";
import { ScanQrCode } from "lucide-react";
import {
  CharehCard,
  CharehCardHeader,
  CharehBadge,
} from "./charehCardPrimitives";

interface charehWebCrawlProps {
  children?: ReactNode;
  node?: any;
}

export const CharehWebCrawl: React.FC<charehWebCrawlProps> = ({
  children,
  node: _node,
}) => {
  return (
    <CharehCard accentColor="blue">
      <CharehCardHeader icon={<ScanQrCode size={15} />} accentColor="blue">
        <CharehBadge color="blue">خزش وب</CharehBadge>
      </CharehCardHeader>
      {children && (
        <div className="px-3 pb-2 text-sm italic text-muted-foreground">
          {children}
        </div>
      )}
    </CharehCard>
  );
};
