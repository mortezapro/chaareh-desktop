import { updateResponseInDb } from "./agent_turn_persistence";
import {
  getOrCreateStreamingEntry,
  cleanupStreamingEntry,
  findToolDefinition,
} from "./agent_tool_streaming";
import { clearPendingLocalAgentInputsForChat } from "./agent_turn_inputs";

import { isAttachmentAccessToolCall } from "./agent_stream_policy";
import { buildPreExecutionToolErrorStatus } from "./agent_stream_errors";

import log from "electron-log";

import { deleteAppBlueprintForChat } from "@/ipc/handlers/app_blueprint_handlers";

import { parsePartialJson } from "./tools/types";

import {
  isModelRefusal,
  MODEL_REFUSAL_WARNING,
} from "@/ipc/utils/model_refusal";

import {
  maybeCaptureRetryReplayEvent,
  maybeCaptureRetryReplayText,
} from "./retry_replay_utils";

import type { LocalAgentPhaseBindings } from "./agent_turn_bindings";
const logger = log.scope("local_agent_handler");
export async function consumeAgentStream(
  bindings: Pick<
    LocalAgentPhaseBindings,
    | "attempt"
    | "fullStream"
    | "abortController"
    | "req"
    | "turn"
    | "responseBeforeAttempt"
    | "pass"
    | "attemptToolInputIds"
    | "registeredToolNames"
    | "ctx"
    | "validatedToolCallIds"
    | "commitToolXml"
    | "rejectedToolCallIds"
    | "completedToolXmlByCallId"
    | "invalidToolCallIds"
    | "retryReplayEvents"
    | "placeholderMessageId"
    | "sendChunk"
    | "sendPreview"
  >,
) {
  const {
    attempt,
    fullStream,
    abortController,
    req,
    turn,
    responseBeforeAttempt,
    pass,
    attemptToolInputIds,
    registeredToolNames,
    ctx,
    validatedToolCallIds,
    commitToolXml,
    rejectedToolCallIds,
    completedToolXmlByCallId,
    invalidToolCallIds,
    retryReplayEvents,
    placeholderMessageId,
    sendChunk,
    sendPreview,
  } = bindings;

  attempt.inThinkingBlock = false;

  try {
    for await (const part of fullStream) {
      if (abortController.signal.aborted) {
        logger.log(`Stream aborted for chat ${req.chatId}`);
        // Clean up pending consent/questionnaire/integration requests to prevent stale UI banners
        clearPendingLocalAgentInputsForChat(req.chatId);
        deleteAppBlueprintForChat(req.chatId);
        break;
      }

      let chunk = "";
      let clearStreamingPreviewAfterChunk = false;

      // Handle thinking block transitions
      if (
        attempt.inThinkingBlock &&
        !["reasoning-delta", "reasoning-end", "reasoning-start"].includes(
          part.type,
        )
      ) {
        chunk = "</think>\n";
        attempt.inThinkingBlock = false;
      }

      switch (part.type) {
        case "finish":
          if (isModelRefusal(part)) {
            // Refusals are successful responses and may arrive after
            // incomplete output, so replace this attempt with a warning.
            turn.fullResponse = responseBeforeAttempt;
            pass.passProducedChatText = false;
            attempt.inThinkingBlock = false;
            chunk = MODEL_REFUSAL_WARNING;
            turn.modelRefused = true;
          }
          break;

        case "text-delta":
          pass.passProducedChatText = true;
          chunk += part.text;
          maybeCaptureRetryReplayText(turn.activeRetryReplayEvents, part.text);
          break;

        case "reasoning-start":
          if (!attempt.inThinkingBlock) {
            chunk = "<think>";
            attempt.inThinkingBlock = true;
          }
          break;

        case "reasoning-delta":
          if (!attempt.inThinkingBlock) {
            chunk = "<think>";
            attempt.inThinkingBlock = true;
          }
          chunk += part.text;
          break;

        case "reasoning-end":
          if (attempt.inThinkingBlock) {
            chunk = "</think>\n";
            attempt.inThinkingBlock = false;
          }
          break;

        case "tool-input-start": {
          // Initialize streaming state for this tool call
          getOrCreateStreamingEntry(part.id, part.toolName);
          attemptToolInputIds.add(part.id);
          break;
        }

        case "tool-input-delta": {
          // Accumulate args and stream XML preview
          const entry = getOrCreateStreamingEntry(part.id);
          if (entry) {
            entry.argsAccumulated += part.delta;
            const toolDef = registeredToolNames.has(entry.toolName)
              ? findToolDefinition(entry.toolName)
              : undefined;
            if (toolDef?.buildXml) {
              const argsPartial = parsePartialJson(entry.argsAccumulated);
              const xml = toolDef.buildXml(argsPartial, false);
              if (xml) {
                turn.streamingPreviewToolCallId = part.id;
                ctx.onXmlStream(xml);
              }
            }
          }
          break;
        }

        case "tool-input-end": {
          // Prepare final XML, but do not persist it until the SDK's
          // matching tool-call confirms that schema validation passed.
          const entry = getOrCreateStreamingEntry(part.id);
          if (entry) {
            const toolDef = registeredToolNames.has(entry.toolName)
              ? findToolDefinition(entry.toolName)
              : undefined;
            if (toolDef?.buildXml) {
              const argsPartial = parsePartialJson(entry.argsAccumulated);
              const xml = toolDef.buildXml(argsPartial, true);
              if (xml) {
                if (validatedToolCallIds.delete(part.id)) {
                  commitToolXml(xml, part.id);
                } else if (!rejectedToolCallIds.has(part.id)) {
                  completedToolXmlByCallId.set(part.id, xml);
                }
              }
            }
          }
          cleanupStreamingEntry(part.id);
          attemptToolInputIds.delete(part.id);
          break;
        }

        case "tool-call":
          // AI SDK keeps the original validation exception on the
          // invalid tool-call part, but stringifies it before the
          // following tool-error part. Remember the call identity so
          // the string-valued error can still be classified as a
          // pre-execution failure.
          if ("invalid" in part && part.invalid === true) {
            invalidToolCallIds.add(part.toolCallId);
            rejectedToolCallIds.add(part.toolCallId);
            completedToolXmlByCallId.delete(part.toolCallId);
          } else {
            const completedXml = completedToolXmlByCallId.get(part.toolCallId);
            if (completedXml) {
              completedToolXmlByCallId.delete(part.toolCallId);
              commitToolXml(completedXml, part.toolCallId);
            } else {
              validatedToolCallIds.add(part.toolCallId);
            }
          }
          if (isAttachmentAccessToolCall(part.toolName, part.input)) {
            turn.usedAttachmentAccessTool = true;
          }
          maybeCaptureRetryReplayEvent(retryReplayEvents, part);
          // Tool execution happens via execute callbacks
          break;

        case "tool-result":
          maybeCaptureRetryReplayEvent(retryReplayEvents, part);
          // Tool results are already handled by the execute callback
          break;

        case "tool-error":
          // Schema validation and unknown-tool errors happen before a
          // tool's execute callback, so the callback cannot replace
          // its pending XML preview with a completed card. Persist a
          // visible terminal state and clear the sidecar only after
          // that status has reached the renderer. Execution errors
          // are excluded because buildAgentToolSet already renders
          // those as chareh-output cards.
          if (invalidToolCallIds.delete(part.toolCallId)) {
            chunk += `${buildPreExecutionToolErrorStatus(
              part.toolName,
              part.error,
            )}\n`;
            clearStreamingPreviewAfterChunk =
              turn.streamingPreviewToolCallId === part.toolCallId;
          }
          break;
      }

      if (chunk) {
        turn.fullResponse += chunk;
        await updateResponseInDb(placeholderMessageId, turn.fullResponse);
        sendChunk(turn.fullResponse);
      }

      if (clearStreamingPreviewAfterChunk) {
        turn.streamingPreview = "";
        turn.streamingPreviewToolCallId = null;
        sendPreview("");
      }

      if (turn.modelRefused) {
        break;
      }
    }
  } catch (error) {
    if (!abortController.signal.aborted) {
      attempt.streamErrorFromIteration = error;
    } else {
      logger.log(`Stream interrupted after abort for chat ${req.chatId}`);
    }
  }

  // Close thinking block if still open
  if (attempt.inThinkingBlock) {
    const closingThinkBlock = "</think>\n";
    turn.fullResponse += closingThinkBlock;
    await updateResponseInDb(placeholderMessageId, turn.fullResponse);
    sendChunk(turn.fullResponse);
  }
  turn.activeRetryReplayEvents = null;
}
