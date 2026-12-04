import type { getModelClient } from "@/ipc/utils/get_model_client";
import type { LocalAgentChat } from "./agent_turn_persistence";

import type { ExecutionProgressGuard } from "./task_execution";

import type { IpcMainInvokeEvent } from "electron";
import type { ToolSet, ModelMessage } from "ai";

import type { ModelSelection, UserSettings } from "@/lib/schemas";

import type { managedContextPolicy } from "./request_context";

import type { ChatStreamParams } from "@/ipc/types";
import type {
  AgentContext,
  UserMessageContentPart,
  FileEditTracker,
} from "./tools/types";

import type { InjectedMessage } from "./prepare_step_utils";

import type { RetryReplayEvent } from "./retry_replay_utils";

import type {
  LocalAgentTurnState,
  LocalAgentPassState,
  LocalAgentAttemptState,
} from "./agent_turn_state";
import type { TextStreamPart } from "ai";
/** Typed dependencies shared by phase-specific Pick contracts; not a process-global runtime. */
export interface LocalAgentPhaseBindings {
  abortController: AbortController;
  accumulatedAiMessages: ModelMessage[];
  agentTools: ToolSet;
  allInjectedMessages: InjectedMessage[];
  allTools: ToolSet;
  appPath: string;
  attempt: LocalAgentAttemptState;
  attemptBaseMessageCount: number;
  attemptToolInputIds: Set<string>;
  buildMode: boolean;
  cancelledImplementerNames: string[];
  charehRequestId: string;
  chat: LocalAgentChat;
  commitToolXml: (xml: string, toolCallId?: string) => void;
  completedToolXmlByCallId: Map<string, string>;
  contextStartedAt: number;
  ctx: AgentContext;
  currentTurnHasOnDiskAttachment: boolean | undefined;
  deferredBuild: ToolSet[string]["execute"] | false | "";
  deliveredExplorerThreadIds: string[];
  evaluateContext: boolean;
  event: IpcMainInvokeEvent;
  executionGuard: ExecutionProgressGuard;
  fileEditTracker: FileEditTracker;
  freeModelMode: boolean | undefined;
  fullStream: AsyncIterable<TextStreamPart<ToolSet>>;
  implementerFallbackSystemPrompt: string | undefined;
  injectProjectReferences: (history: ModelMessage[]) => void;
  invalidToolCallIds: Set<string>;
  legacyMemoryMessages: WeakSet<ModelMessage>;
  managedKey: string | undefined;
  managedToolNames: string[] | undefined;
  maxToolCallSteps: number;
  maybePerformPendingCompaction: (options?: {
    showOnTopOfCurrentResponse?: boolean;
    force?: boolean;
  }) => Promise<boolean>;
  mcpToolsForRegistration: ToolSet;
  messageOverride: ModelMessage[] | undefined;
  mutationTurnId: string;
  normalizeToolCallIdsForTarget: <T extends ModelMessage>(messages: T[]) => T[];
  optimizeContext: boolean;
  originalSystemPrompt: string;
  pass: LocalAgentPassState;
  pendingUserMessages: UserMessageContentPart[][];
  persistCompactionFallback: () => Promise<void>;
  placeholderMessageId: number;
  planModeOnly: boolean;
  policy: ReturnType<typeof managedContextPolicy>;
  preCommitHookAvailable: boolean;
  projectEvidence: string | undefined;
  projectEvidenceMs: number;
  projectMemoryContext: string | undefined;
  readOnly: boolean;
  referencedApps: { appName: string; appPath: string }[];
  refreshImplementerContext: AgentContext["refreshImplementerContext"];
  registeredToolNames: Set<string>;
  rejectedToolCallIds: Set<string>;
  req: ChatStreamParams;
  responseBeforeAttempt: string;
  retryReplayEvents: RetryReplayEvent[];
  selectedModel: ModelSelection;
  sendChunk: (response: string, options?: { fullMessages?: boolean }) => void;
  sendPreview: (content: string) => void;
  settings: UserSettings;
  shouldWarnIfAttachmentUnread: boolean;
  spawnedImplementerThreadIds: string[];
  spawnedSubagentThreadIds: string[];
  systemPrompt: string;
  toolProfile: "agent" | "build";
  turn: LocalAgentTurnState;
  turnOnlyBaseMessages: ModelMessage[];
  validatedToolCallIds: Set<string>;
  warningMessages: string[];
  messageHistory: ModelMessage[];
  modelClient: Awaited<ReturnType<typeof getModelClient>>["modelClient"];
  synthesizedExplorerThreadIds: Set<string>;
  maxOutputTokens: number | undefined;
  temperature: number | undefined;
}
