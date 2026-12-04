import type { ModelMessage } from "ai";
import type { ModelSelection, UserSettings } from "@/lib/schemas";
import type { AgentContext } from "./tools/types";
export interface LocalAgentStreamOptions {
  placeholderMessageId: number;
  systemPrompt: string;
  charehRequestId: string;
  /**
   * If true, the agent operates in read-only mode (e.g., ask mode).
   * State-modifying tools are disabled, and no commits/deploys are made.
   */
  readOnly?: boolean;
  /**
   * If true, only include tools allowed in plan mode.
   * This includes read-only exploration tools and planning-specific tools.
   */
  planModeOnly?: boolean;
  /**
   * If provided, use these messages instead of fetching from the database.
   * Used for summarization where messages need to be transformed.
   */
  messageOverride?: ModelMessage[];
  settingsOverride?: UserSettings;
  modelSelectionOverride?: ModelSelection;
  freeModelMode?: boolean;
  /** Fail-closed tool and orchestration surface for this mode. */
  toolProfile?: "agent" | "build";
  /** Snapshot shared by the prompt and toolset for this writable turn. */
  preCommitHookAvailable?: boolean;
  /**
   * Apps referenced via `@app:Name` mentions in the user's prompt.
   * Read-only tools can target these via an `app_name` parameter.
   */
  referencedApps?: {
    appName: string;
    appPath: string;
  }[];
  currentTurnHasOnDiskAttachment?: boolean;
  /** Lazily refreshed provider context and prompt for writable Implementers. */
  refreshImplementerContext?: AgentContext["refreshImplementerContext"];
  /** Provider-less capability-aware prompt used if refresh fails. */
  implementerFallbackSystemPrompt?: string;
}
