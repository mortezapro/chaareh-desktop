import { useState } from "react";
import { useAtom } from "jotai";
import {
  MoreHorizontal,
  Search,
  Replace,
  Hash,
  WrapText,
  Minus,
  Plus,
} from "lucide-react";
import { editorPreferencesAtom } from "@/atoms/editorWorkspaceAtoms";
import { Button } from "@/components/ui/button";
import { DeveloperToolbox } from "./DeveloperToolbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const editorEditActions = [
  {
    label: "Duplicate line / selection",
    action: "editor.action.copyLinesDownAction",
  },
  { label: "Move line up", action: "editor.action.moveLinesUpAction" },
  { label: "Move line down", action: "editor.action.moveLinesDownAction" },
  { label: "Delete line", action: "editor.action.deleteLines" },
  { label: "Toggle line comment", action: "editor.action.commentLine" },
  { label: "Select all occurrences", action: "editor.action.selectHighlights" },
  { label: "Sort selected lines", action: "editor.action.sortLinesAscending" },
  { label: "Jump to matching bracket", action: "editor.action.jumpToBracket" },
  { label: "Fold all", action: "editor.foldAll" },
  { label: "Unfold all", action: "editor.unfoldAll" },
];

export function EditorTools({
  onAction,
}: {
  onAction: (action: string) => void;
}) {
  const [preferences, setPreferences] = useAtom(editorPreferencesAtom);
  const [open, setOpen] = useState(false);
  const [toolboxOpen, setToolboxOpen] = useState(false);
  return (
    <div
      role="group"
      aria-label="Editor tools"
      dir="ltr"
      className="flex shrink-0 items-center gap-1 border-b bg-muted/15 px-2 py-1"
    >
      {[
        {
          label: "Find in file",
          shortcut: "Ctrl+F",
          action: "actions.find",
          icon: Search,
        },
        {
          label: "Replace in file",
          shortcut: "Ctrl+H",
          action: "editor.action.startFindReplaceAction",
          icon: Replace,
        },
        {
          label: "Go to line",
          shortcut: "Ctrl+G",
          action: "editor.action.gotoLine",
          icon: Hash,
        },
      ].map(({ label, shortcut, action, icon: Icon }) => (
        <Button
          key={action}
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label={label}
          title={`${label} (${shortcut})`}
          onClick={() => onAction(action)}
        >
          <Icon className="size-3.5" />
        </Button>
      ))}
      <Button
        variant="ghost"
        size="icon"
        className="size-7 shrink-0"
        aria-label="Word wrap"
        aria-pressed={preferences.wordWrap}
        title="Word wrap"
        onClick={() =>
          setPreferences((current) => ({
            ...current,
            wordWrap: !current.wordWrap,
          }))
        }
      >
        <WrapText className="size-3.5" />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              aria-label="More editor tools"
              title="More editor tools"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          dir="ltr"
          finalFocus={false}
          className="max-h-96 w-72 overflow-y-auto p-2 text-left scrollbar-on-hover"
        >
          <Button
            variant="secondary"
            className="mb-2 h-8 w-full justify-start text-xs"
            onClick={() => {
              setOpen(false);
              setToolboxOpen(true);
            }}
          >
            Developer toolbox
          </Button>
          <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Edit & navigate
          </p>
          {editorEditActions.map(({ label, action }) => (
            <Button
              key={action}
              variant="ghost"
              className="h-8 w-full justify-start text-xs"
              onClick={() => {
                setOpen(false);
                onAction(action);
              }}
            >
              {label}
            </Button>
          ))}
          <div className="mt-2 space-y-2 border-t px-2 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              View
            </p>
            <Button
              variant="outline"
              className="h-8 w-full justify-between text-xs"
              aria-label="Minimap"
              aria-pressed={preferences.minimap}
              onClick={() =>
                setPreferences((current) => ({
                  ...current,
                  minimap: !current.minimap,
                }))
              }
            >
              Minimap
              <span className="text-muted-foreground">
                {preferences.minimap ? "On" : "Off"}
              </span>
            </Button>
            <div className="flex items-center justify-between text-xs">
              <span>Font size</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label="Decrease font size"
                  disabled={preferences.fontSize <= 10}
                  onClick={() =>
                    setPreferences((current) => ({
                      ...current,
                      fontSize: Math.max(10, current.fontSize - 1),
                    }))
                  }
                >
                  <Minus className="size-3.5" />
                </Button>
                <span className="font-mono">{preferences.fontSize}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label="Increase font size"
                  disabled={preferences.fontSize >= 24}
                  onClick={() =>
                    setPreferences((current) => ({
                      ...current,
                      fontSize: Math.min(24, current.fontSize + 1),
                    }))
                  }
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
            </div>
            <Button
              variant="ghost"
              className="h-8 w-full justify-start text-xs"
              onClick={() =>
                setPreferences({
                  wordWrap: false,
                  minimap: true,
                  fontSize: 13,
                  tabSize: 2,
                })
              }
            >
              Reset editor view
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <DeveloperToolbox open={toolboxOpen} onOpenChange={setToolboxOpen} />
    </div>
  );
}
