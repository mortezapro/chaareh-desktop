import { Button } from "@/components/ui/button";
import { Upload } from "lucide-react";
import { useState } from "react";
import { ImportAppDialog } from "./ImportAppDialog";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";

export function ImportAppButton({
  className,
  variant = "default",
  size = "default",
  iconOnly = false,
}: {
  className?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  iconOnly?: boolean;
}) {
  const { t } = useTranslation("home");
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <div className={cn("px-4 pb-1 flex justify-center", className)}>
        <Button
          variant={variant}
          size={size}
          aria-label={iconOnly ? t("importApp") : undefined}
          title={iconOnly ? t("importApp") : undefined}
          onClick={() => setIsDialogOpen(true)}
        >
          <Upload
            aria-hidden="true"
            className={cn("h-4 w-4", !iconOnly && "me-2")}
          />
          {!iconOnly && t("importApp")}
        </Button>
      </div>
      <ImportAppDialog
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
      />
    </>
  );
}
