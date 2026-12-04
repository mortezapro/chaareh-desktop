import { ModelPicker } from "./ModelPicker";
import { ChatModeSelector } from "./ChatModeSelector";

export function ChatInputControls({ showMode = true }: { showMode?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-1 [&>[data-testid=model-picker]]:min-w-0 [&>[data-testid=model-picker]]:flex-1 [&>[data-testid=model-picker]]:max-w-56">
      {showMode && <ChatModeSelector />}
      {showMode && (
        <div aria-hidden="true" className="h-4 w-px shrink-0 bg-border/60" />
      )}
      <ModelPicker />
    </div>
  );
}
