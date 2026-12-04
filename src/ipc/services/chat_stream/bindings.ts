import type { sourceSelections } from "@/shared/dom_selection_context";
import type { IpcMainInvokeEvent } from "electron";

import type { ModelMessage } from "ai";

import type { messages } from "@/db/schema";

import type { ChatStreamParams } from "@/ipc/types";

import type { CodebaseFile } from "@/utils/codebase";

import type { ModelClient } from "@/ipc/utils/get_model_client";

import type {
  MentionedAppCodebaseEntry,
  MentionedAppReference,
} from "@/ipc/utils/mention_apps";

import type { resolveChatModeForTurn } from "@/ipc/handlers/chat_mode_resolution";

import type { acceptChatTurn } from "@/ipc/handlers/chat_turn_acceptance";

import type {
  resolveAttachmentDeliveryConfig,
  StoredChatAttachment,
} from "@/ipc/utils/chat_attachment_utils";

import type { StreamChat } from "./request_db";
import type { ChatStreamRequestState } from "./request_state";
import type { ModelSelection, UserSettings } from "@/lib/schemas";
import type { AgentContext } from "@/desktop-features/main/ipc/handlers/local_agent/tools/types";
import type { createLegacyStreamRequester } from "./legacy_request";
export type AcceptedStreamTurn = ReturnType<typeof acceptChatTurn> & {
  userMessageId: number;
};
export type StreamPromptMessage = {
  role: "user" | "assistant" | "system";
  content: string;
  sourceCommitHash: string | null;
  commitHash: string | null;
};
export interface ChatStreamBindings {
  abortController: AbortController;
  acceptedTurn: AcceptedStreamTurn;
  aiRules: string;
  appPath: string;
  attachmentDeliveryConfig: ReturnType<typeof resolveAttachmentDeliveryConfig>;
  baseSettings: UserSettings;
  chat: StreamChat;
  chatMessages: ModelMessage[];
  codeExplorerAvailable: boolean;
  codebaseInfo: string;
  defaultAiUserPrompt: string;
  displayUserPrompt: string | undefined;
  event: IpcMainInvokeEvent;
  files: CodebaseFile[];
  freeModelMode: boolean;
  historyExplorerAvailable: boolean;
  implementPlanDisplayPrompt: string | undefined;
  implementerFallbackSystemPrompt: string;
  isAcceptedReplay: boolean;
  isAskMode: boolean;
  isBuildMode: boolean;
  isClaudeSubscription: boolean;
  isCodexSubscription: boolean;
  isDeepContextEnabled: boolean | undefined;
  isEngineEnabled: boolean;
  isLocalAgentMode: boolean;
  isPlanMode: boolean;
  isSecurityReviewIntent: boolean;
  isSummarizeIntent: boolean;
  limitedMessageHistory: StreamPromptMessage[];
  localAgentAiUserPrompt: string;
  mentionedAppsCodebases: MentionedAppCodebaseEntry[];
  mode: Awaited<ReturnType<typeof resolveChatModeForTurn>>;
  modelClient: ModelClient;
  otherAppsCodebaseInfo: string;
  placeholderAssistantMessage: typeof messages.$inferSelect;
  preCommitHookAvailable: boolean;
  processResponseChunkUpdate: (args: {
    fullResponse: string;
  }) => Promise<string>;
  referencedAppsForAgent: MentionedAppReference[];
  refreshImplementerContext: AgentContext["refreshImplementerContext"];
  req: ChatStreamParams;
  selectedSourceComponents: ReturnType<typeof sourceSelections>;
  selection: { selectedModel: ModelSelection };
  settings: UserSettings;
  simpleStreamText: ReturnType<typeof createLegacyStreamRequester>;
  state: ChatStreamRequestState;
  storedAttachments: StoredChatAttachment[];
  systemPrompt: string;
  themePrompt: string;
  updatedChat: StreamChat;
  userMessageId: number;
  userPrompt: string;
  willUseLocalAgentStream: boolean;
}
