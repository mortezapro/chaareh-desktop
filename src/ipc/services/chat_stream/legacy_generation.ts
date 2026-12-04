import { ModelMessage } from "ai";
import { db } from "@/db";
import { messages } from "@/db/schema";

import { eq } from "drizzle-orm";

import { getcharehAppPath } from "@/paths/paths";

import { dryRunSearchReplace } from "@/ipc/processors/response_processor";

import log from "electron-log";
import { sendTelemetryEvent } from "@/ipc/utils/telemetry";

import { appendCancelledResponseNotice } from "@/shared/chatCancellation";

import { isTurboEditsV2Enabled } from "@/lib/schemas";

import { takePartialResponseForStream } from "./tracking";

import { createEmptyTextStream, processStreamChunks } from "./chunk_processor";
import { removeNonEssentialTags, hasUnclosedcharehWrite } from "./content";

import type { ChatStreamBindings } from "./bindings";
const logger = log.scope("chat_stream_handlers");
export async function runLegacyStream(
  bindings: Pick<
    ChatStreamBindings,
    | "simpleStreamText"
    | "chatMessages"
    | "modelClient"
    | "files"
    | "state"
    | "abortController"
    | "req"
    | "processResponseChunkUpdate"
    | "settings"
    | "updatedChat"
    | "placeholderAssistantMessage"
  >,
) {
  const {
    simpleStreamText,
    chatMessages,
    modelClient,
    files,
    state,
    abortController,
    req,
    processResponseChunkUpdate,
    settings,
    updatedChat,
    placeholderAssistantMessage,
  } = bindings;
  let modelRefused = false;

  // When calling streamText, the messages need to be properly formatted for mixed content
  const fullStream = modelRefused
    ? createEmptyTextStream()
    : (
        await simpleStreamText({
          chatMessages,
          modelClient,
          files: files,
        })
      ).fullStream;

  // Process the stream as before
  try {
    const result = await processStreamChunks({
      fullStream,
      fullResponse: state.fullResponse,
      abortController,
      chatId: req.chatId,
      processResponseChunkUpdate,
    });
    state.fullResponse = result.fullResponse;
    if (result.modelRefused) {
      modelRefused = true;
    }

    if (!modelRefused && isTurboEditsV2Enabled(settings)) {
      let issues = await dryRunSearchReplace({
        fullResponse: state.fullResponse,
        appPath: getcharehAppPath(updatedChat.app.path),
      });
      sendTelemetryEvent("search_replace:fix", {
        attemptNumber: 0,
        success: issues.length === 0,
        issueCount: issues.length,
        errors: issues.map((i) => ({
          filePath: i.filePath,
          error: i.error,
        })),
      });

      let searchReplaceFixAttempts = 0;
      const originalFullResponse = state.fullResponse;
      const previousAttempts: ModelMessage[] = [];
      while (
        issues.length > 0 &&
        searchReplaceFixAttempts < 2 &&
        !abortController.signal.aborted
      ) {
        logger.warn(
          `Detected search-replace issues (attempt #${searchReplaceFixAttempts + 1}): ${issues.map((i) => i.error).join(", ")}`,
        );
        const formattedSearchReplaceIssues = issues
          .map(({ filePath, error }) => {
            return `File path: ${filePath}\nError: ${error}`;
          })
          .join("\n\n");

        state.fullResponse += `<chareh-output type="warning" message="Could not apply Turbo Edits properly for some of the files; re-generating code...">${formattedSearchReplaceIssues}</chareh-output>`;
        await processResponseChunkUpdate({
          fullResponse: state.fullResponse,
        });

        logger.info(
          `Attempting to fix search-replace issues, attempt #${searchReplaceFixAttempts + 1}`,
        );

        const fixSearchReplacePrompt =
          searchReplaceFixAttempts === 0
            ? `There was an issue with the following \`chareh-search-replace\` tags. Make sure you use \`chareh-read\` to read the latest version of the file and then trying to do search & replace again.`
            : `There was an issue with the following \`chareh-search-replace\` tags. Please fix the errors by generating the code changes using \`chareh-write\` tags instead.`;
        searchReplaceFixAttempts++;
        const userPrompt = {
          role: "user",
          content: `${fixSearchReplacePrompt}\n\n${formattedSearchReplaceIssues}`,
        } as const;

        const { fullStream: fixSearchReplaceStream } = await simpleStreamText({
          // Build messages: reuse chat history and original full response, then ask to fix search-replace issues.
          chatMessages: [
            ...chatMessages,
            { role: "assistant", content: originalFullResponse },
            ...previousAttempts,
            userPrompt,
          ],
          modelClient,
          files: files,
        });
        previousAttempts.push(userPrompt);
        const result = await processStreamChunks({
          fullStream: fixSearchReplaceStream,
          fullResponse: state.fullResponse,
          abortController,
          chatId: req.chatId,
          processResponseChunkUpdate,
        });
        state.fullResponse = result.fullResponse;
        if (result.modelRefused) {
          modelRefused = true;
          break;
        }
        previousAttempts.push({
          role: "assistant",
          content: removeNonEssentialTags(result.incrementalResponse),
        });

        // Re-check for issues after the fix attempt
        issues = await dryRunSearchReplace({
          fullResponse: result.incrementalResponse,
          appPath: getcharehAppPath(updatedChat.app.path),
        });

        sendTelemetryEvent("search_replace:fix", {
          attemptNumber: searchReplaceFixAttempts,
          success: issues.length === 0,
          issueCount: issues.length,
          errors: issues.map((i) => ({
            filePath: i.filePath,
            error: i.error,
          })),
        });
      }
    }

    if (
      !modelRefused &&
      !abortController.signal.aborted &&
      hasUnclosedcharehWrite(state.fullResponse)
    ) {
      let continuationAttempts = 0;
      while (
        hasUnclosedcharehWrite(state.fullResponse) &&
        continuationAttempts < 2 &&
        !abortController.signal.aborted
      ) {
        logger.warn(
          `Received unclosed chareh-write tag, attempting to continue, attempt #${continuationAttempts + 1}`,
        );
        continuationAttempts++;

        const { fullStream: contStream } = await simpleStreamText({
          // Build messages: replay history, then ask the model to continue from the partial response.
          chatMessages: [
            ...chatMessages,
            {
              role: "assistant",
              content: state.fullResponse,
            },
            {
              role: "user",
              content:
                "Your previous response did not finish completely. Continue exactly where you left off without any preamble.",
            },
          ],
          modelClient,
          files: files,
        });
        const result = await processStreamChunks({
          fullStream: contStream,
          fullResponse: state.fullResponse,
          abortController,
          chatId: req.chatId,
          processResponseChunkUpdate,
          includeReasoning: false,
        });
        state.fullResponse = result.fullResponse;
        if (result.modelRefused) {
          modelRefused = true;
          break;
        }
      }
    }
  } catch (streamError) {
    // Check if this was an abort error
    if (abortController.signal.aborted) {
      const chatId = req.chatId;
      const partialResponse = takePartialResponseForStream(abortController);
      try {
        // Update the placeholder assistant message with the partial content and cancellation note
        await db
          .update(messages)
          .set({
            content: appendCancelledResponseNotice(partialResponse),
          })
          .where(eq(messages.id, placeholderAssistantMessage.id));

        logger.log(
          `Updated cancelled response for placeholder message ${placeholderAssistantMessage.id} in chat ${chatId}`,
        );
      } catch (error) {
        logger.error(
          `Error saving partial response for chat ${chatId}:`,
          error,
        );
      }
      return true;
    }
    throw streamError;
  }

  return false;
}
