import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { McpCatalogEntry } from "@/ipc/types/mcp_catalog";
import { AZURE_DEVOPS_CATALOG_SLUG } from "@/ipc/shared/builtin_mcp_catalog";
import { useTranslation } from "react-i18next";

function quoteIfSpaced(token: string): string {
  return /\s/.test(token) ? `'${token}'` : token;
}

/**
 * Consent gate for adding a local (stdio) catalog plugin. A stdio plugin
 * runs a version-pinned package on the user's machine, so adding one asks for
 * confirmation and shows the command that will run.
 */
export function StdioCatalogConsentDialog({
  entry,
  onConfirm,
  onCancel,
}: {
  // Null (or a non-stdio entry) keeps the dialog closed; the parent
  // sets it to the pending stdio entry to open.
  entry: McpCatalogEntry | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation("home");
  if (!entry || entry.transport !== "stdio") return null;
  const isBuiltInAzureDevOps = entry.slug === AZURE_DEVOPS_CATALOG_SLUG;
  // Show any entry env vars as a prefix, e.g. `SOME_VAR=1 npx -y pkg@1.2.3`.
  // Quote values/args that contain whitespace so token boundaries stay
  // visible; this is for reading, not shell-safe copy-paste.
  const envPrefix = Object.entries(entry.env ?? {})
    .map(([key, value]) => `${key}=${quoteIfSpaced(value)}`)
    .join(" ");
  const fullCommand = [
    envPrefix,
    entry.command,
    ...entry.args.map(quoteIfSpaced),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isBuiltInAzureDevOps
              ? "فعال‌سازی افزونه داخلی"
              : t("pages.plugins.runTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-3">
            <span className="block">
              {isBuiltInAzureDevOps
                ? "این افزونه روی همین دستگاه اجرا می‌شود و اطلاعات اتصال را به بک‌اند چاره ارسال نمی‌کند."
                : t("pages.plugins.runDescription", { name: entry.name })}
            </span>
            {!isBuiltInAzureDevOps && (
              <span className="block">{t("pages.plugins.runWarning")}</span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!isBuiltInAzureDevOps && (
          <div className="min-w-0 space-y-1">
            <p className="text-muted-foreground text-xs">
              {t("pages.plugins.thisWillRun")}
            </p>
            <pre className="text-foreground bg-muted overflow-x-auto rounded-md p-3 text-xs">
              <code>{fullCommand}</code>
            </pre>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>
            {t("pages.library.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {t("pages.plugins.add")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
