import { Circle, FileCode2, X } from "lucide-react";
import { useAtomValue, useSetAtom } from "jotai";
import { selectedFileAtom } from "@/atoms/viewAtoms";
import {
  closeAllEditorTabsAtom,
  closeEditorTabAtom,
  closeOtherEditorTabsAtom,
  type EditorTab,
} from "@/atoms/editorWorkspaceAtoms";
import { useUnsavedFiles } from "@/hooks/useUnsavedFiles";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

export function EditorTabs({
  appId,
  tabs,
}: {
  appId: number;
  tabs: readonly EditorTab[];
}) {
  const selected = useAtomValue(selectedFileAtom);
  const unsaved = useUnsavedFiles(appId);
  const setSelected = useSetAtom(selectedFileAtom);
  const closeTab = useSetAtom(closeEditorTabAtom);
  const closeOthers = useSetAtom(closeOtherEditorTabsAtom);
  const closeAll = useSetAtom(closeAllEditorTabsAtom);
  const handleClose = (path: string) => {
    if (
      unsaved.has(path) &&
      !window.confirm(`تغییرات ذخیره‌نشده «${path}» کنار گذاشته شود؟`)
    )
      return;
    const index = tabs.findIndex((tab) => tab.path === path);
    closeTab({ appId, path });
    if (selected?.path === path)
      setSelected(
        tabs[index + 1]
          ? { path: tabs[index + 1].path }
          : tabs[index - 1]
            ? { path: tabs[index - 1].path }
            : null,
      );
  };
  const handleCloseOthers = (path: string) => {
    const dirtyOthers = tabs.filter(
      (tab) => tab.path !== path && unsaved.has(tab.path),
    );
    if (
      dirtyOthers.length > 0 &&
      !window.confirm(
        `${dirtyOthers.length} فایل تغییرات ذخیره‌نشده دارد. سایر تب‌ها بسته شوند؟`,
      )
    )
      return;
    closeOthers({ appId, path });
    setSelected({ path });
  };
  const handleCloseAll = () => {
    const dirtyCount = tabs.filter((tab) => unsaved.has(tab.path)).length;
    if (
      dirtyCount > 0 &&
      !window.confirm(
        `${dirtyCount} فایل تغییرات ذخیره‌نشده دارد. همه تب‌ها بسته شوند؟`,
      )
    )
      return;
    closeAll(appId);
    setSelected(null);
  };
  return (
    <div
      dir="ltr"
      className="code-workspace-tabs flex min-h-10 shrink-0 overflow-x-auto border-b bg-muted/30 scrollbar-on-hover"
      role="tablist"
      aria-label="فایل‌های باز"
    >
      {tabs.map((tab) => (
        <ContextMenu key={tab.path}>
          <ContextMenuTrigger className="flex">
            <div
              role="tab"
              tabIndex={
                selected?.path === tab.path ||
                (!selected && tabs[0]?.path === tab.path)
                  ? 0
                  : -1
              }
              aria-selected={selected?.path === tab.path}
              className={`group relative flex min-w-32 max-w-56 items-center gap-2 border-r px-3 py-2.5 text-xs transition-colors ${selected?.path === tab.path ? "bg-background text-foreground shadow-[inset_0_2px_0_#3574f0]" : "text-muted-foreground hover:bg-background/60"}`}
              onClick={() => setSelected({ path: tab.path })}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === "Delete") {
                  event.preventDefault();
                  handleClose(tab.path);
                  return;
                }
                const index = tabs.findIndex((item) => item.path === tab.path);
                const nextIndex =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index - 1 + tabs.length) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : event.key === "Enter" || event.key === " "
                            ? index
                            : null;
                if (nextIndex === null) return;
                event.preventDefault();
                setSelected({ path: tabs[nextIndex].path });
                event.currentTarget
                  .closest('[role="tablist"]')
                  ?.querySelectorAll<HTMLElement>('[role="tab"]')
                  [nextIndex]?.focus();
              }}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                handleClose(tab.path);
              }}
              onDoubleClick={() => undefined}
              title={tab.path}
            >
              <FileCode2 className="size-3.5 shrink-0 text-blue-500" />
              <span className="truncate font-mono">
                {tab.path.split("/").pop()}
              </span>
              {unsaved.has(tab.path) && (
                <Circle
                  className="size-2 shrink-0 fill-amber-500 text-amber-500"
                  aria-label="ذخیره‌نشده"
                />
              )}
              <button
                type="button"
                className="ms-auto rounded p-0.5 opacity-0 hover:bg-muted group-hover:opacity-100 focus:opacity-100"
                aria-label={`بستن ${tab.path}`}
                onClick={(event) => {
                  event.stopPropagation();
                  handleClose(tab.path);
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onClick={() => handleClose(tab.path)}>
              بستن
            </ContextMenuItem>
            <ContextMenuItem onClick={() => handleCloseOthers(tab.path)}>
              بستن سایر تب‌ها
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => {
                handleCloseAll();
              }}
            >
              بستن همه تب‌ها
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ))}
    </div>
  );
}
