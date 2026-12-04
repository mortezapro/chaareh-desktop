import { useEffect, useState } from "react";
import { MoreHorizontal, Trash2 } from "lucide-react";
import type { ListedApp } from "@/ipc/types/app";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslation } from "react-i18next";

interface AppShowcaseCardProps {
  app: ListedApp;
  thumbnailUrl: string | null;
  onClick: (appId: number) => void;
  isSelectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (appId: number) => void;
  onDelete?: (appId: number) => void;
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const codePoint = trimmed.codePointAt(0);
  return codePoint
    ? String.fromCodePoint(codePoint).toUpperCase()
    : trimmed[0].toUpperCase();
}

export function AppShowcaseCard({
  app,
  thumbnailUrl,
  onClick,
  isSelectionMode = false,
  isSelected = false,
  onToggleSelect,
  onDelete,
}: AppShowcaseCardProps) {
  const { t } = useTranslation("home");
  const [imageBroken, setImageBroken] = useState(false);
  useEffect(() => {
    setImageBroken(false);
  }, [thumbnailUrl]);
  const showImage = thumbnailUrl && !imageBroken;

  const handleClick = () => {
    if (isSelectionMode) {
      onToggleSelect?.(app.id);
    } else {
      onClick(app.id);
    }
  };

  return (
    <div className="group relative w-full aspect-[4/3]">
      <button
        type="button"
        onClick={handleClick}
        title={app.name}
        data-testid={`app-showcase-card-${app.name}`}
        data-selected={isSelectionMode ? isSelected : undefined}
        role={isSelectionMode ? "checkbox" : undefined}
        aria-checked={isSelectionMode ? isSelected : undefined}
        className={cn(
          "relative w-full h-full rounded-xl overflow-hidden border bg-muted hover:shadow-md transition-all duration-200 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          isSelectionMode && isSelected
            ? "border-primary ring-2 ring-primary/40"
            : "border-border hover:border-primary/40",
        )}
      >
        {showImage ? (
          <img
            src={thumbnailUrl!}
            alt=""
            loading="lazy"
            onError={() => setImageBroken(true)}
            className="absolute inset-0 w-full h-full object-cover object-top"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/10 to-primary/30">
            <span className="text-3xl font-semibold text-primary/80">
              {getInitial(app.name)}
            </span>
          </div>
        )}
        {isSelectionMode && (
          <div className="absolute top-2 left-2 flex items-center justify-center rounded bg-background/90 p-1 shadow-sm pointer-events-none">
            <Checkbox
              checked={isSelected}
              tabIndex={-1}
              aria-hidden="true"
              data-testid={`app-showcase-card-${app.name}-checkbox`}
            />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/50 to-transparent pt-8 pb-2.5 px-3">
          <p className="text-sm font-semibold text-white truncate text-left">
            {app.name}
          </p>
        </div>
      </button>
      {!isSelectionMode && onDelete && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<button type="button" />}
            aria-label={`عملیات ${app.name}`}
            data-testid={`app-showcase-card-${app.name}-menu`}
            className="absolute top-2 end-2 rounded-md bg-background/90 p-1.5 text-foreground shadow-sm opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
            onClick={(event) => event.stopPropagation()}
          >
            <MoreHorizontal className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDelete(app.id)}
              data-testid={`app-showcase-card-${app.name}-delete`}
            >
              <Trash2 className="h-4 w-4" />
              {t("pages.apps.deleteApps", { count: 1 })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
