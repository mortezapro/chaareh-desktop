import { useEffect, useState } from "react";
import { FileCode, RotateCcw, Save, Settings2, WrapText } from "lucide-react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  editorPreferencesAtom,
  recentlyClosedEditorTabsByAppAtom,
  openEditorTabAtom,
} from "@/atoms/editorWorkspaceAtoms";
import { selectedFileAtom } from "@/atoms/viewAtoms";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";

export function EditorCommandPalette({
  appId,
  files,
}: {
  appId: number;
  files: readonly string[];
}) {
  const [quickOpen, setQuickOpen] = useState(false);
  const [commands, setCommands] = useState(false);
  const [preferences, setPreferences] = useAtom(editorPreferencesAtom);
  const recent =
    useAtomValue(recentlyClosedEditorTabsByAppAtom).get(appId) ?? [];
  const reopenPath = recent.find((path) => files.includes(path));
  const openTab = useSetAtom(openEditorTabAtom);
  const setSelected = useSetAtom(selectedFileAtom);
  const open = (path: string) => {
    openTab({ appId, path, pinned: true });
    setSelected({ path });
    setQuickOpen(false);
    setCommands(false);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "p" && event.shiftKey) {
        event.preventDefault();
        setCommands(true);
      } else if (event.key.toLowerCase() === "p") {
        event.preventDefault();
        setQuickOpen(true);
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("chareh:save-active-editor"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <>
      <div
        dir="ltr"
        role="group"
        aria-label="File navigation"
        className="flex shrink-0 items-center gap-1"
      >
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Quick open"
          onClick={() => setQuickOpen(true)}
          title="Quick open (Ctrl+P)"
        >
          <FileCode className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Commands"
          onClick={() => setCommands(true)}
          title="Command palette (Ctrl+Shift+P)"
        >
          <Settings2 className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Reopen"
          disabled={!reopenPath}
          onClick={() => {
            if (reopenPath) open(reopenPath);
          }}
          title="Reopen closed file"
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>
      <CommandDialog
        open={quickOpen}
        onOpenChange={setQuickOpen}
        title="باز کردن سریع فایل"
        description="نام فایل را جست‌وجو کنید"
      >
        <CommandInput autoFocus placeholder="نام فایل را وارد کنید…" />
        <CommandList>
          <CommandEmpty>فایلی پیدا نشد.</CommandEmpty>
          <CommandGroup heading="فایل‌ها">
            {files.map((path) => (
              <CommandItem key={path} value={path} onSelect={() => open(path)}>
                <FileCode />{" "}
                <span className="truncate" dir="ltr">
                  {path}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
      <CommandDialog
        open={commands}
        onOpenChange={setCommands}
        title="پالت فرمان"
        description="فرمان موردنظر را جست‌وجو کنید"
      >
        <CommandInput autoFocus placeholder="یک فرمان وارد کنید…" />
        <CommandList>
          <CommandEmpty>فرمانی پیدا نشد.</CommandEmpty>
          <CommandGroup heading="ویرایشگر">
            <CommandItem
              onSelect={() => {
                window.dispatchEvent(
                  new CustomEvent("chareh:save-active-editor"),
                );
                setCommands(false);
              }}
            >
              <Save />
              ذخیره فایل فعال<CommandShortcut>Ctrl+S</CommandShortcut>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setPreferences({
                  ...preferences,
                  wordWrap: !preferences.wordWrap,
                });
                setCommands(false);
              }}
            >
              <WrapText />
              {preferences.wordWrap
                ? "غیرفعال کردن شکستن خطوط"
                : "فعال کردن شکستن خطوط"}
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setPreferences({
                  ...preferences,
                  minimap: !preferences.minimap,
                });
                setCommands(false);
              }}
            >
              <Settings2 />
              {preferences.minimap ? "پنهان کردن نقشه کد" : "نمایش نقشه کد"}
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setPreferences({
                  ...preferences,
                  fontSize:
                    preferences.fontSize >= 18 ? 11 : preferences.fontSize + 1,
                });
                setCommands(false);
              }}
            >
              <Settings2 />
              اندازه قلم: {preferences.fontSize}px
            </CommandItem>
            <CommandItem
              onSelect={() => {
                setPreferences({
                  ...preferences,
                  tabSize: preferences.tabSize === 2 ? 4 : 2,
                });
                setCommands(false);
              }}
            >
              <Settings2 />
              اندازه Tab: {preferences.tabSize}
            </CommandItem>
            {reopenPath && (
              <CommandItem onSelect={() => open(reopenPath)}>
                <RotateCcw />
                بازکردن دوباره آخرین تب بسته‌شده
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
