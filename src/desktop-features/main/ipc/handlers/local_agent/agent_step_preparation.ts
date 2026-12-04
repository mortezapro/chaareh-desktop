import {
  buildChatMessageHistory,
  injectReferencedAppsReminder,
} from "./agent_stream_history";

import { buildTerminatedRetryContinuationInstruction } from "./agent_stream_errors";

import {
  projectToolEvidenceMessages,
  toolEvidenceStats,
} from "./tool_evidence";

import {
  readProjectMemory,
  projectMemoryPrompt,
} from "@/ipc/services/project_memory";

import {
  managedPromptSections,
  USER_FACING_LANGUAGE_REMINDER,
} from "@/prompts/local_agent_prompt";

import { asSchema, ToolSet, ModelMessage } from "ai";
import log from "electron-log";

import { buildProjectMap } from "./project_map";

import {
  consolidateRequestBlocks,
  inputSize,
  requestBlock,
  type RequestBlock,
} from "./request_context";
import { specializedGuideCatalog } from "./tools/read_guide";

import {
  prepareStepMessages,
  hasUnfinishedToolBatch,
  hasIncompleteTodos,
  sanitizeStepMessages,
} from "./prepare_step_utils";

import type { PrepareStepFunction, PrepareStepResult } from "ai";
import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function prepareAgentStep(
  options: Parameters<PrepareStepFunction<ToolSet>>[0],
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "messageOverride"
    | "turn"
    | "settings"
    | "maybePerformPendingCompaction"
    | "chat"
    | "placeholderMessageId"
    | "referencedApps"
    | "agentTools"
    | "registeredToolNames"
    | "ctx"
    | "turnOnlyBaseMessages"
    | "injectProjectReferences"
    | "attempt"
    | "pass"
    | "attemptBaseMessageCount"
    | "allInjectedMessages"
    | "accumulatedAiMessages"
    | "retryReplayEvents"
    | "persistCompactionFallback"
    | "pendingUserMessages"
    | "req"
    | "normalizeToolCallIdsForTarget"
    | "evaluateContext"
    | "managedToolNames"
    | "policy"
    | "originalSystemPrompt"
    | "appPath"
    | "projectMemoryContext"
    | "legacyMemoryMessages"
    | "allTools"
    | "charehRequestId"
    | "planModeOnly"
    | "readOnly"
    | "buildMode"
    | "selectedModel"
    | "systemPrompt"
    | "projectEvidence"
    | "projectEvidenceMs"
    | "optimizeContext"
    | "managedKey"
  >,
): Promise<PrepareStepResult<ToolSet>> {
  const {
    messageOverride,
    turn,
    settings,
    maybePerformPendingCompaction,
    placeholderMessageId,
    referencedApps,
    agentTools,
    registeredToolNames,
    ctx,
    turnOnlyBaseMessages,
    injectProjectReferences,
    attempt,
    pass,
    attemptBaseMessageCount,
    allInjectedMessages,
    accumulatedAiMessages,
    retryReplayEvents,
    persistCompactionFallback,
    pendingUserMessages,
    req,
    normalizeToolCallIdsForTarget,
    evaluateContext,
    managedToolNames,
    policy,
    originalSystemPrompt,
    appPath,
    projectMemoryContext,
    legacyMemoryMessages,
    allTools,
    charehRequestId,
    planModeOnly,
    readOnly,
    buildMode,
    selectedModel,
    systemPrompt,
    projectEvidence,
    projectEvidenceMs,
    optimizeContext,
    managedKey,
  } = bindings;

  let stepOptions = options;

  if (
    !messageOverride &&
    turn.compactBeforeNextStep &&
    !hasUnfinishedToolBatch(options.messages) &&
    !turn.compactedMidTurn &&
    settings.enableContextCompaction !== false
  ) {
    turn.compactBeforeNextStep = false;
    const compacted = await maybePerformPendingCompaction({
      showOnTopOfCurrentResponse: true,
      force: true,
    });

    if (compacted) {
      turn.compactedMidTurn = true;
      // Preserve only messages generated after this compaction boundary.
      turn.postMidTurnCompactionStartStep = options.stepNumber;
      const compactedMessageHistory = buildChatMessageHistory(
        bindings.chat.messages,
        {
          // Keep the structured in-flight assistant/tool messages from
          // the current stream instead of the placeholder DB content.
          excludeMessageIds: new Set([placeholderMessageId]),
        },
      );
      // The referenced-apps reminder lives only in-memory on the
      // latest user message and is not persisted, so rebuilding
      // history from the DB drops it. Re-inject so post-compaction
      // tool steps keep the explicit app_name allow-list.
      if (referencedApps.length > 0) {
        injectReferencedAppsReminder(compactedMessageHistory, referencedApps, {
          codeExplorerAvailable: agentTools.spawn_agent != undefined,
          registeredToolNames,
        });
      }
      if (turn.persistedTodoNotice && hasIncompleteTodos(ctx.todos)) {
        const userIndex = compactedMessageHistory.findIndex(
          (message) => message.role === "user",
        );
        compactedMessageHistory.splice(
          Math.max(0, userIndex),
          0,
          turn.persistedTodoNotice,
        );
      }
      compactedMessageHistory.push(...turnOnlyBaseMessages);
      injectProjectReferences(compactedMessageHistory);
      attempt.compactedBaseMessages = pass.needsContinuationInstruction
        ? [
            ...compactedMessageHistory,
            buildTerminatedRetryContinuationInstruction(),
          ]
        : compactedMessageHistory;
      // The SDK response tail is unchanged within this attempt.
      // Shift existing screenshots/context by only the base delta.
      const injectionBaseDelta =
        attempt.compactedBaseMessages.length - attemptBaseMessageCount;
      for (const injection of allInjectedMessages) {
        injection.insertAtIndex += injectionBaseDelta;
      }
      // Later passes/retries must start from the same compacted base.
      // Earlier passes are represented by the persisted summary.
      turn.currentMessageHistory = compactedMessageHistory;
      accumulatedAiMessages.length = 0;
      turn.lastCompletedStepHistory = [];
      retryReplayEvents.length = 0;
      pass.injectionBaseMessageCount = attempt.compactedBaseMessages.length;
      // Keep a durable marker now and the displayed post-compaction
      // remainder on every exit that cannot save SDK history.
      turn.postCompactionContentStart = turn.fullResponse.length;
      turn.savedFinalAiMessages = false;
      await persistCompactionFallback();
    } else {
      // Prevent repeated compaction attempts if the first one fails.
      turn.compactionFailedMidTurn = true;
    }
  }

  if (attempt.compactedBaseMessages) {
    stepOptions = {
      ...options,
      messages: [
        ...attempt.compactedBaseMessages,
        ...options.messages.slice(attemptBaseMessageCount),
      ],
    };
  }

  const previousInjectionCount = allInjectedMessages.length;
  const preparedStep = prepareStepMessages(
    stepOptions,
    pendingUserMessages,
    allInjectedMessages,
  );
  // Capture context at the point the model first receives it. Replay
  // message counts differ from SDK responses (e.g. text coalescing),
  // so replay events, rather than SDK indexes, preserve chronology.
  for (const injection of allInjectedMessages.slice(previousInjectionCount)) {
    retryReplayEvents.push({
      type: "injected-user-message",
      message: injection.message,
    });
  }

  // prepareStepMessages returns undefined when it has no additional
  // injections/cleanups to apply. If we already replaced the base
  // message history (e.g., after mid-turn compaction), we still need
  // to return the updated options.
  let result =
    preparedStep ?? (stepOptions === options ? undefined : stepOptions);

  // Defensive: ensure injected user messages and split tool result
  // messages don't break tool_use/tool_result pairing. This also
  // runs when prepareStepMessages had no other changes to apply.
  const normalizedStep = sanitizeStepMessages(
    result?.messages ?? stepOptions.messages,
  );
  if (normalizedStep.changed) {
    logger.warn(
      `Normalized local-agent tool-call transcript before step for chat ${req.chatId}`,
    );
    result = {
      ...(result ?? stepOptions),
      messages: normalizedStep.messages,
    };
  }

  const targetMessages = result?.messages ?? stepOptions.messages;
  const normalizedTargetMessages =
    normalizeToolCallIdsForTarget(targetMessages);
  if (normalizedTargetMessages !== targetMessages) {
    result = {
      ...(result ?? stepOptions),
      messages: normalizedTargetMessages,
    };
  }

  const evidenceBase = result?.messages ?? stepOptions.messages;
  const evidenceMessages = projectToolEvidenceMessages(
    evidenceBase,
    agentTools,
  );
  const evidenceStats = toolEvidenceStats(agentTools);
  if (evidenceStats && evidenceStats.modelChars < evidenceStats.originalChars)
    logger.debug("Model-only tool context projection", {
      chatId: req.chatId,
      ...evidenceStats,
    });
  if (evidenceMessages !== evidenceBase)
    result = {
      ...(result ?? stepOptions),
      messages: evidenceMessages,
    };
  if (evaluateContext && managedToolNames) {
    const active = registeredToolNames;
    const scope = String(bindings.chat.app.id);
    const block = (
      id: string,
      kind: RequestBlock["kind"],
      content: string,
      authority: RequestBlock["authority"] = "system",
      version = 1,
    ) =>
      requestBlock({
        id,
        kind,
        content,
        authority,
        version,
        scope,
        source: "local-agent",
      });
    const guides =
      policy.stage >= 2 && active.has("read_guide")
        ? specializedGuideCatalog(active).map(
            (guide) => `${guide.id} (${guide.description})`,
          )
        : [];
    const prompt = managedPromptSections(
      originalSystemPrompt,
      active,
      policy.stage,
    );
    const blocks = [block("core", "core", prompt.core)];
    if (guides.length)
      blocks.push(
        block(
          "catalog",
          "guide",
          `Optional detailed guides via read_guide: ${guides.join(", ")}.`,
        ),
      );
    if (prompt.compatibilityText) {
      blocks.push(
        block(
          "project-rules-and-extensions",
          "rules",
          prompt.compatibilityText,
        ),
      );
    }
    if (policy.stage >= 3) {
      const map = await buildProjectMap({
        appPath,
        projectId: bindings.chat.app.id,
        request: req.prompt,
        selectedPaths: req.selectedComponents?.flatMap((component) =>
          component.kind === "dom" ? [] : [component.relativePath],
        ),
        databaseProvider: ctx.databaseProvider ?? null,
        databaseTools: managedToolNames.filter((name) =>
          ["get_database_table_schema", "execute_sql"].includes(name),
        ),
      }).catch(() => undefined);
      if (map) blocks.push(block("project-map", "map", map, "reference"));
    }
    if (policy.stage >= 4) {
      const memory = await readProjectMemory(bindings.chat.app.id).catch(
        () => undefined,
      );
      if (memory)
        blocks.push(
          block(
            "project-memory",
            "memory",
            projectMemoryPrompt(memory),
            "reference",
            memory.revision,
          ),
        );
      else if (projectMemoryContext)
        blocks.push(
          block(
            "project-memory",
            "memory",
            projectMemoryContext,
            "reference",
            0,
          ),
        );
    }
    blocks.push(block("language", "language", USER_FACING_LANGUAGE_REMINDER));
    const consolidated =
      policy.stage >= 4
        ? consolidateRequestBlocks(blocks)
        : { blocks, removedBytes: 0, removedBlocks: 0 };
    const system = consolidated.blocks
      .filter((part) => part.authority === "system" && part.kind !== "language")
      .map((part) => part.content)
      .join("\n\n");
    const messages = (result?.messages ?? stepOptions.messages).filter(
      (message) => policy.stage < 4 || !legacyMemoryMessages.has(message),
    );
    const referenceMessages = consolidated.blocks
      .filter((part) => part.authority === "reference")
      .map((part): ModelMessage => ({
        role: "user",
        content: part.content,
      }));
    let lastUser = messages.length - 1;
    while (lastUser >= 0 && messages[lastUser].role !== "user") lastUser--;
    messages.splice(
      lastUser < 0 ? messages.length : lastUser,
      0,
      ...referenceMessages,
    );
    messages.push(
      ...consolidated.blocks
        .filter((part) => part.kind === "language")
        .map((part): ModelMessage => ({
          role: "system",
          content: part.content,
        })),
    );
    const toolSchemas = await Promise.all(
      managedToolNames.map(async (name) => ({
        name,
        description: allTools[name].description,
        parameters: await asSchema(allTools[name].inputSchema).jsonSchema,
      })),
    );
    logger.debug("Managed context request estimate", {
      requestId: charehRequestId,
      policy,
      mode: planModeOnly
        ? "plan"
        : readOnly
          ? "ask"
          : buildMode
            ? "build"
            : "agent",
      model: selectedModel.name,
      step: options.stepNumber,
      baselineSystem: inputSize(systemPrompt),
      ...(policy.mode === "shadow" && {
        baselineMessages: inputSize(
          JSON.stringify([
            ...(result?.messages ?? stepOptions.messages),
            {
              role: "system",
              content: USER_FACING_LANGUAGE_REMINDER,
            },
          ]),
        ),
      }),
      sections: consolidated.blocks.map((part) => ({
        id: part.id,
        ...inputSize(part.content),
      })),
      messages: inputSize(JSON.stringify(messages)),
      toolCount: toolSchemas.length,
      toolSchemas: inputSize(JSON.stringify(toolSchemas)),
      removedBlocks: consolidated.removedBlocks,
      removedBytes: consolidated.removedBytes,
      loadedGuides: turn.loadedGuides,
      projectEvidenceChars: projectEvidence?.length ?? 0,
      projectEvidenceMs,
    });
    if (optimizeContext)
      return {
        ...result,
        system,
        messages,
        activeTools: managedToolNames,
      };
  }
  // Keep output language close to every request, including after
  // compaction and English tool output. This is model-only context.
  if (managedKey && !messageOverride) {
    result = {
      ...(result ?? stepOptions),
      messages: [
        ...(result?.messages ?? stepOptions.messages),
        { role: "system", content: USER_FACING_LANGUAGE_REMINDER },
      ],
    };
  }
  return managedToolNames
    ? { ...result, activeTools: managedToolNames }
    : result;
}
