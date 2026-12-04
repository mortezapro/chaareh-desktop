import { ArrowLeft } from "lucide-react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";

interface BackButtonProps {
  onClick?: () => void;
  label?: string;
  className?: string;
  fallbackTo?: string;
  "data-testid"?: string;
}

export function BackButton({
  onClick,
  label,
  className,
  fallbackTo = "/",
  ...rest
}: BackButtonProps) {
  const { t, i18n } = useTranslation("common");
  const isRtl = i18n.resolvedLanguage === "fa" || i18n.language === "fa";
  const router = useRouter();
  const navigate = useNavigate();

  const handleClick = () => {
    if (onClick) {
      onClick();
      return;
    }
    if (router.history.length > 1) {
      router.history.back();
    } else {
      navigate({ to: fallbackTo });
    }
  };

  return (
    <Button
      onClick={handleClick}
      variant="ghost"
      size="sm"
      className={cn(
        "group mb-4 inline-flex items-center gap-2 h-9 ps-3 pe-4 rounded-full text-muted-foreground hover:text-foreground active:scale-[0.97] transition-[colors,transform] duration-150 ease-out",
        className,
      )}
      {...rest}
    >
      <ArrowLeft
        className={cn(
          "h-4 w-4 transition-transform duration-200 ease-out",
          isRtl
            ? "rotate-180 group-hover:translate-x-1"
            : "group-hover:-translate-x-1",
        )}
      />
      <span className="text-sm font-medium">{label ?? t("goBack")}</span>
    </Button>
  );
}
