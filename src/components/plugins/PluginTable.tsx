import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownAZ,
  Check,
  Loader2,
  Power,
  PowerOff,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";

export type PluginTableCommand = "enable" | "disable" | "delete";
export type PluginTableRow = {
  id: string;
  name: string;
  description?: string;
  kind: string;
  enabled: boolean;
  enableBlocked?: boolean;
  disabled?: boolean;
  status: ReactNode;
  tools: ReactNode;
  actions: ReactNode;
  onOpen: () => void;
};

export function PluginTable({
  rows,
  label,
  loading = false,
  busy = false,
  onCommand,
  allowDelete = false,
  onRefresh,
}: {
  rows: PluginTableRow[];
  label: string;
  loading?: boolean;
  busy?: boolean;
  onCommand: (
    row: PluginTableRow,
    command: PluginTableCommand,
  ) => Promise<unknown>;
  allowDelete?: boolean;
  onRefresh?: () => Promise<unknown>;
}) {
  const { t } = useTranslation("common");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState("");
  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    const filtered = rows.filter(
      (row) =>
        (!q ||
          `${row.name} ${row.description ?? ""} ${row.kind}`
            .toLocaleLowerCase()
            .includes(q)) &&
        (filter === "all" || row.enabled === (filter === "enabled")),
    );
    return sort
      ? [...filtered].sort((a, b) => a.name.localeCompare(b.name))
      : filtered;
  }, [rows, search, filter, sort]);
  const selectable = visible.filter((row) => !row.disabled);
  const picked = selectable.filter((row) => selected.has(row.id));
  const locked = loading || pending || busy;
  const eligible = (command: PluginTableCommand) =>
    picked.filter(
      (row) =>
        command === "delete" ||
        (command === "enable"
          ? !row.enabled && !row.enableBlocked
          : row.enabled),
    );
  const run = async (command: PluginTableCommand) => {
    if (running.current || busy) return;
    const targets = eligible(command);
    if (!targets.length) return;
    running.current = true;
    setPending(true);
    setNotice("");
    setConfirmDelete(false);
    try {
      const results = await Promise.allSettled(
        targets.map((row) =>
          Promise.resolve().then(() => onCommand(row, command)),
        ),
      );
      const succeeded = new Set(
        targets
          .filter((_, index) => results[index].status === "fulfilled")
          .map((row) => row.id),
      );
      const failures = targets.filter(
        (_, index) => results[index].status === "rejected",
      );
      setSelected(
        (current) => new Set([...current].filter((id) => !succeeded.has(id))),
      );
      setNotice(
        t("pluginTable.result", {
          success: succeeded.size,
          failed: failures.length,
        }) +
          (failures.length
            ? ` ${failures.map((row) => row.name).join("، ")}`
            : ""),
      );
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  const resetSelection = () => {
    setSelected(new Set());
    setNotice("");
  };
  return (
    <div
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      aria-busy={loading || pending}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 p-4">
        <div className="relative min-w-48 flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            className="ps-9 bg-background"
            aria-label={t("pluginTable.search")}
            placeholder={t("pluginTable.search")}
            value={search}
            disabled={locked}
            onChange={(event) => {
              setSearch(event.target.value);
              resetSelection();
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-lg border bg-background p-1"
            role="group"
            aria-label={t("pluginTable.filter")}
          >
            {(["all", "enabled", "disabled"] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={filter === value ? "secondary" : "ghost"}
                aria-pressed={filter === value}
                disabled={locked}
                onClick={() => {
                  setFilter(value);
                  resetSelection();
                }}
              >
                {t(`pluginTable.${value}`)}
              </Button>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={sort}
            disabled={locked}
            onClick={() => setSort(!sort)}
          >
            <ArrowDownAZ className="size-4" />
            {t("pluginTable.sort")}
          </Button>
          {onRefresh && (
            <Button
              size="sm"
              variant="outline"
              disabled={locked}
              onClick={() => {
                if (running.current) return;
                running.current = true;
                setPending(true);
                void Promise.resolve()
                  .then(onRefresh)
                  .catch(() => setNotice(t("pluginTable.refreshFailed")))
                  .finally(() => {
                    running.current = false;
                    setPending(false);
                  });
              }}
            >
              {t("pluginTable.refresh")}
            </Button>
          )}
        </div>
      </div>
      <div className="flex min-h-14 flex-wrap items-center gap-2 border-b bg-primary/3 px-4 py-2">
        <span className="me-auto text-sm text-muted-foreground">
          {loading ? (
            <Skeleton className="h-4 w-24" />
          ) : picked.length ? (
            t("pluginTable.selected", { count: picked.length })
          ) : (
            t("pluginTable.count", { count: visible.length })
          )}
        </span>
        {picked.length > 0 && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={locked || !eligible("enable").length}
              onClick={() => void run("enable")}
            >
              <Power className="size-4" />
              {t("pluginTable.enableSelected")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={locked || !eligible("disable").length}
              onClick={() => void run("disable")}
            >
              <PowerOff className="size-4" />
              {t("pluginTable.disableSelected")}
            </Button>
            {allowDelete && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={locked}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" />
                {t("pluginTable.deleteSelected")}
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={t("pluginTable.clear")}
              disabled={locked}
              onClick={resetSelection}
            >
              <X className="size-4" />
            </Button>
          </>
        )}
        {pending && (
          <Loader2
            className="size-4 animate-spin"
            aria-label={t("loading")}
            role="img"
          />
        )}
      </div>
      <div className="overflow-x-auto scrollbar-on-hover">
        <table
          className="w-full min-w-180 border-collapse text-start text-sm"
          aria-label={label}
        >
          <thead className="bg-muted/35 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-12 px-4 py-3">
                <Checkbox
                  aria-label={t("pluginTable.selectAll")}
                  disabled={locked || !selectable.length}
                  checked={
                    !!selectable.length && picked.length === selectable.length
                  }
                  indeterminate={
                    picked.length > 0 && picked.length < selectable.length
                  }
                  onCheckedChange={() =>
                    setSelected(
                      picked.length === selectable.length
                        ? new Set()
                        : new Set(selectable.map((row) => row.id)),
                    )
                  }
                />
              </th>
              {(["name", "type", "status", "tools", "actions"] as const).map(
                (column) => (
                  <th
                    key={column}
                    scope="col"
                    className="px-4 py-3 text-start font-medium"
                  >
                    {t(`pluginTable.${column}`)}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {loading
              ? Array.from({ length: 5 }, (_, index) => (
                  <tr
                    key={index}
                    data-testid="plugin-skeleton-row"
                    aria-hidden="true"
                  >
                    <td className="px-4 py-4">
                      <Skeleton className="size-4 rounded" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="mt-2 h-3 w-48" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-6 w-16 rounded-md" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-6 w-20 rounded-full" />
                    </td>
                    <td className="px-4 py-4">
                      <Skeleton className="h-3 w-24" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <Skeleton className="h-8 w-20" />
                        <Skeleton className="h-5 w-8 rounded-full" />
                      </div>
                    </td>
                  </tr>
                ))
              : visible.map((row) => (
                  <tr
                    key={row.id}
                    data-testid="plugin-row"
                    data-state={selected.has(row.id) ? "selected" : undefined}
                    className="transition-colors hover:bg-muted/35 data-[state=selected]:bg-primary/5"
                  >
                    <td className="px-4 py-4">
                      <Checkbox
                        aria-label={t("pluginTable.select", { name: row.name })}
                        checked={selected.has(row.id)}
                        disabled={locked || row.disabled}
                        onCheckedChange={(checked) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (checked) next.add(row.id);
                            else next.delete(row.id);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="max-w-96 px-4 py-4">
                      <button
                        type="button"
                        className="text-start font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                        aria-label={t("pluginTable.open", { name: row.name })}
                        onClick={row.onOpen}
                      >
                        {row.name}
                      </button>
                      {row.description && (
                        <p
                          className="mt-1 truncate text-xs text-muted-foreground"
                          title={row.description}
                        >
                          {row.description}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <span className="rounded-md border bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                        {row.kind}
                      </span>
                    </td>
                    <td className="px-4 py-4">{row.status}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-muted-foreground">
                      {row.tools}
                    </td>
                    <td className="px-4 py-4">
                      <fieldset
                        disabled={locked}
                        className="flex items-center justify-end gap-2 disabled:opacity-60"
                      >
                        {row.actions}
                      </fieldset>
                    </td>
                  </tr>
                ))}
            {!loading && !visible.length && (
              <tr>
                <td
                  colSpan={6}
                  className="p-12 text-center text-muted-foreground"
                >
                  {rows.length
                    ? t("pluginTable.noResults")
                    : t("pluginTable.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div
        aria-live="polite"
        className="flex min-h-10 items-center gap-2 border-t px-4 py-2 text-xs text-muted-foreground"
      >
        {notice ? (
          <>
            <Check className="size-3.5" aria-hidden />
            {notice}
          </>
        ) : (
          t("pluginTable.hint")
        )}
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("pluginTable.deleteTitle", { count: picked.length })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("pluginTable.deleteDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="max-h-32 overflow-auto text-sm">
            {picked.map((row) => row.name).join("، ")}
          </p>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void run("delete")}>
              {t("delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
