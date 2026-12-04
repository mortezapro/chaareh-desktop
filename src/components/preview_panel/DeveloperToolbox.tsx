import { useState } from "react";
import { Copy, ArrowDownUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  developerTools,
  transformDeveloperText,
  type DeveloperTool,
} from "./developerTools";

export function DeveloperToolbox({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [tool, setTool] = useState<DeveloperTool>("json-format");
  const resetResult = () => {
    setResult(null);
    setError("");
    setMessage("");
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir="ltr"
        className="code-workspace max-h-[85vh] overflow-y-auto text-left sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>Developer toolbox</DialogTitle>
          <DialogDescription>
            Local scratchpad for JSON, encoding, timestamps and text. Project
            files are not modified.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {["JSON", "Encoding", "Time", "Text"].map((group) => (
            <div key={group} className="flex flex-wrap items-center gap-1.5">
              <span className="w-16 text-xs text-muted-foreground">
                {group}
              </span>
              {developerTools
                .filter((item) => item.group === group)
                .map((item) => (
                  <Button
                    key={item.id}
                    variant={tool === item.id ? "secondary" : "ghost"}
                    size="sm"
                    className="h-7 text-xs"
                    aria-pressed={tool === item.id}
                    onClick={() => {
                      setTool(item.id);
                      resetResult();
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
            </div>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-xs font-medium">
            Input
            <Textarea
              aria-label="Tool input"
              dir="ltr"
              className="mt-2 h-56 resize-y font-mono text-xs"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                resetResult();
              }}
              placeholder={
                tool === "iso-unix"
                  ? "2026-01-01T00:00:00Z"
                  : "Paste text here…"
              }
              spellCheck={false}
            />
          </label>
          <label className="space-y-2 text-xs font-medium">
            Output
            <Textarea
              aria-label="Tool output"
              dir="ltr"
              className="mt-2 h-56 resize-y bg-muted/20 font-mono text-xs"
              value={result ?? ""}
              readOnly
              spellCheck={false}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="break-words text-sm text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              resetResult();
              try {
                setResult(transformDeveloperText(tool, input));
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Unable to transform input.",
                );
              }
            }}
          >
            Run tool
          </Button>
          <Button
            variant="outline"
            disabled={result === null}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(result ?? "");
                setMessage("Copied to clipboard.");
              } catch {
                setError(
                  "Unable to copy. Select and copy the output manually.",
                );
              }
            }}
          >
            <Copy className="size-3.5" />
            Copy output
          </Button>
          <Button
            variant="ghost"
            disabled={result === null}
            onClick={() => {
              setInput(result ?? "");
              resetResult();
            }}
          >
            <ArrowDownUp className="size-3.5" />
            Use output as input
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setInput("");
              resetResult();
            }}
          >
            Clear
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
