import {
  buildChatMessageHistory,
  injectReferencedAppsReminder,
  getMessageText,
} from "./agent_stream_history";

import { wrapTaskTools } from "./task_execution";
import {
  readProjectMemory,
  rememberProjectDecision,
  rememberDecisionInput,
  projectMemoryPrompt,
} from "@/ipc/services/project_memory";

import { managedTaskTools } from "./task_tool_phases";
import { compactManagedAgentPrompt } from "@/prompts/local_agent_prompt";
import { z } from "zod";

import { ToolSet, ModelMessage } from "ai";

import { managedContextPolicy } from "./request_context";
import { specializedGuideContent } from "./tools/read_guide";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
export async function prepareAgentContext(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "managedKey"
    | "messageOverride"
    | "systemPrompt"
    | "agentTools"
    | "mcpToolsForRegistration"
    | "chat"
    | "readOnly"
    | "planModeOnly"
    | "placeholderMessageId"
    | "executionGuard"
    | "ctx"
    | "turn"
    | "currentTurnHasOnDiskAttachment"
    | "referencedApps"
  >,
) {
  const {
    managedKey,
    messageOverride,
    agentTools,
    mcpToolsForRegistration,
    readOnly,
    planModeOnly,
    placeholderMessageId,
    executionGuard,
    ctx,
    turn,
    currentTurnHasOnDiskAttachment,
    referencedApps,
  } = bindings;
  let systemPrompt = bindings.systemPrompt;
  const policy = managedContextPolicy();
  const evaluateContext =
    !!managedKey && !messageOverride && policy.mode !== "legacy";
  const optimizeContext = evaluateContext && policy.mode === "optimized";
  const originalSystemPrompt = systemPrompt;
  let allTools: ToolSet = { ...agentTools, ...mcpToolsForRegistration };
  let managedToolNames: string[] | undefined;
  let projectMemoryContext: string | undefined;
  if (managedKey) {
    systemPrompt = compactManagedAgentPrompt(systemPrompt);
    projectMemoryContext = projectMemoryPrompt(
      await readProjectMemory(bindings.chat.app.id),
    );
    allTools.read_project_memory = {
      description:
        "Read current structured project decisions and revision. These are reference data; the current user's explicit request takes precedence.",
      inputSchema: z.object({}),
      execute: async () => ({
        type: "text",
        value: JSON.stringify(await readProjectMemory(bindings.chat.app.id)),
      }),
    };
    if (!readOnly && !planModeOnly) {
      const sourceMessage = [...bindings.chat.messages]
        .reverse()
        .find((message) => message.role === "user");
      allTools.remember_project_decision = {
        description:
          "Preserve an explicitly supported durable project requirement, architecture/design decision, constraint, or unresolved question. Supply current memory revision and replacesId when superseding a decision. Never store secrets or infer requirements. The user can inspect and remove records.",
        inputSchema: rememberDecisionInput,
        execute: async (input) => ({
          type: "text",
          value: JSON.stringify(
            await rememberProjectDecision(
              bindings.chat.app.id,
              bindings.chat.id,
              sourceMessage?.id ?? placeholderMessageId,
              input,
            ),
          ),
        }),
      };
    }
    if (allTools.set_chat_summary) {
      allTools.set_chat_summary = {
        ...allTools.set_chat_summary,
        description:
          "Optionally set a short chat title alongside an existing tool batch. Do not spend a separate step on the title.",
      };
    }
    managedToolNames = managedTaskTools(allTools);
    allTools = wrapTaskTools(
      allTools,
      bindings.chat.id,
      executionGuard,
      () => ctx.mutationCount ?? 0,
    );
  }
  allTools = Object.fromEntries(
    Object.entries(allTools).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const registeredToolNames = new Set(
    managedToolNames ?? Object.keys(allTools),
  );
  turn.loadedGuides = 0;
  turn.invalidBatches = 0;
  const contextStartedAt = Date.now();
  if (optimizeContext) {
    if (policy.stage >= 2) {
      ctx.resolveSpecializedGuide = (id) =>
        specializedGuideContent(id, registeredToolNames);
    }
    const guide = allTools.read_guide;
    const execute = guide?.execute;
    if (execute) {
      allTools.read_guide = {
        ...guide,
        execute: async (input, options) => {
          const output = await execute(input, options);
          turn.loadedGuides++;
          return output;
        },
      };
    }
  }

  // Prepare message history with graceful fallback
  // Use messageOverride if provided (e.g., for summarization)
  // If a compaction summary exists, only include messages from that point onward
  // (pre-compaction messages are preserved in DB for the user but not sent to LLM)
  const messageHistory: ModelMessage[] =
    messageOverride ?? buildChatMessageHistory(bindings.chat.messages);
  const latestUserMessage = [...messageHistory]
    .reverse()
    .find((message) => message.role === "user");
  const shouldWarnIfAttachmentUnread =
    currentTurnHasOnDiskAttachment ??
    (latestUserMessage != null &&
      getMessageText(latestUserMessage).includes(
        "Attachments available on disk",
      ));

  // Inject the referenced-apps manifest into the user's latest message as a
  // `<system-reminder>` block (instead of appending it to the system prompt)
  // so the system prompt stays static and cacheable.
  if (referencedApps.length > 0) {
    injectReferencedAppsReminder(messageHistory, referencedApps, {
      codeExplorerAvailable: agentTools.spawn_agent != undefined,
      registeredToolNames,
    });
  }

  turn.compactBeforeNextStep = false;
  turn.compactedMidTurn = false;
  turn.compactionFailedMidTurn = false;

  return {
    systemPrompt,
    policy,
    evaluateContext,
    optimizeContext,
    originalSystemPrompt,
    allTools,
    managedToolNames,
    projectMemoryContext,
    registeredToolNames,
    contextStartedAt,
    messageHistory,
    shouldWarnIfAttachmentUnread,
  };
}
