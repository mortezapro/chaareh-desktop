import { CheckIcon } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { formatEffortLevel } from "@/lib/modelEffort";

export function ModelEffortMenu({
  levels,
  currentEffort,
  defaultEffort,
  onSelect,
}: {
  levels: readonly string[];
  currentEffort: string;
  defaultEffort: string;
  onSelect: (level: string) => void;
}) {
  return (
    <DropdownMenuSubContent className="w-52">
      <DropdownMenuLabel>سطح استدلال</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {levels.map((level) => (
        <DropdownMenuItem key={level} onClick={() => onSelect(level)}>
          <span>{formatEffortLevel(level)}</span>
          {level === defaultEffort && (
            <span className="text-xs text-muted-foreground">(پیش‌فرض)</span>
          )}
          {level === currentEffort && (
            <CheckIcon className="ml-auto size-3.5 text-primary" />
          )}
        </DropdownMenuItem>
      ))}
    </DropdownMenuSubContent>
  );
}
