import { useTranslation } from "react-i18next";
import { useMemo, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useMcp } from "@/hooks/useMcp";
import { useMcpCatalog } from "@/hooks/useMcpCatalog";
import { sourceOf } from "./CatalogCard";
import { Button } from "@/components/ui/button";
import { catalogCardStatus } from "./catalogCardStatus";
import { StdioCatalogConsentDialog } from "./StdioCatalogConsentDialog";
import { useAddFromCatalog } from "./useAddFromCatalog";

export function CatalogSection() {
  const { t } = useTranslation("common");
  const [search, setSearch] = useState("");
  const {
    addFromCatalog,
    addingSlug,
    connectingServerId,
    pendingStdioEntry,
    confirmPendingStdio,
    cancelPendingStdio,
  } = useAddFromCatalog();

  const catalogQuery = useMcpCatalog();

  const { servers } = useMcp();

  const entries = catalogQuery.data?.entries ?? [];
  const addedSlugs = useMemo(
    () => new Set(catalogQuery.data?.addedSlugs ?? []),
    [catalogQuery.data?.addedSlugs],
  );
  const availableEntries = useMemo(
    () => entries.filter((entry) => !addedSlugs.has(entry.slug)),
    [addedSlugs, entries],
  );

  const serverBySlug = useMemo(() => {
    const map = new Map<string, (typeof servers)[number]>();
    for (const server of servers) {
      if (server.catalogSlug) map.set(server.catalogSlug, server);
    }
    return map;
  }, [servers]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return availableEntries;
    return availableEntries.filter((e) =>
      [e.name, e.slug, e.description ?? "", e.category ?? ""].some((field) =>
        field.toLowerCase().includes(needle),
      ),
    );
  }, [availableEntries, search]);

  // Keep the catalog area visible while the remote list is being retrieved.
  // Rendering nothing here made the page look complete even though plugin
  // suggestions from the backend had not arrived yet.
  if (catalogQuery.isLoading) {
    return (
      <div
        className="mt-10 flex min-h-32 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground"
        role="status"
        aria-live="polite"
        data-testid="catalog-section-loading"
      >
        <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
        در حال بارگذاری فهرست افزونه‌ها…
      </div>
    );
  }

  // An empty or unreachable catalog is intentionally not shown as a section.
  if (availableEntries.length === 0) {
    return null;
  }

  return (
    <div className="mt-10" data-testid="catalog-section">
      <StdioCatalogConsentDialog
        entry={pendingStdioEntry}
        onConfirm={confirmPendingStdio}
        onCancel={cancelPendingStdio}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            افزودن از کاتالوگ
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            افزونه‌های گزینش‌شده که با کمترین پیکربندی متصل می‌شوند.
          </p>
        </div>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="جست‌وجو در کاتالوگ"
          aria-label="جست‌وجو در کاتالوگ"
          className="max-w-xs"
        />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="overflow-x-auto scrollbar-on-hover">
          <table
            className="w-full min-w-160 text-start text-sm"
            aria-label={t("pluginTable.catalogLabel")}
          >
            <thead className="border-b bg-muted/35 text-xs text-muted-foreground">
              <tr>
                {["افزونه", "دسته‌بندی", "نوع اتصال", "عملیات"].map((title) => (
                  <th
                    key={title}
                    scope="col"
                    className="px-4 py-3 text-start font-medium"
                  >
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.map((entry) => {
                const status = catalogCardStatus({
                  entry,
                  addedSlugs,
                  serverBySlug,
                  connectingServerId,
                });
                return (
                  <tr
                    key={entry.slug}
                    data-testid="catalog-row"
                    className="hover:bg-muted/35 transition-colors"
                  >
                    <td className="max-w-96 px-4 py-4">
                      <div className="flex items-center gap-2 font-medium">
                        {entry.name}
                        {entry.featured && (
                          <Star
                            className="size-3.5 fill-amber-400 text-amber-500"
                            aria-label="برگزیده"
                          />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                        {entry.description}
                      </p>
                      <p
                        className="mt-1 truncate text-xs text-muted-foreground"
                        dir="ltr"
                      >
                        {sourceOf(entry)}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-xs text-muted-foreground">
                      {entry.category ?? "سایر"}
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-md border bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                        {entry.transport === "stdio"
                          ? "محلی"
                          : entry.oauth
                            ? "OAuth"
                            : "HTTP"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-end">
                      {status === "not-added" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            addingSlug !== null ||
                            connectingServerId !== null ||
                            pendingStdioEntry !== null
                          }
                          onClick={() => void addFromCatalog(entry)}
                        >
                          {addingSlug === entry.slug
                            ? "در حال افزودن…"
                            : t("pluginTable.catalogAdd")}
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {status === "connecting"
                            ? "در حال اتصال…"
                            : status === "needs-connect"
                              ? "متصل نیست"
                              : "افزوده شد"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td
                    colSpan={4}
                    className="p-10 text-center text-muted-foreground"
                  >
                    هیچ موردی از کاتالوگ با جست‌وجوی شما هم‌خوانی ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
