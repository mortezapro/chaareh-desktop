import { ToolSet, TextStreamPart } from "ai";

import log from "electron-log";

import { sanitizeMcpToolResult } from "@/ipc/utils/mcp_result_sanitizer";

import { cleanFullResponse } from "@/ipc/utils/cleanFullResponse";
import { escapeXmlAttr, escapeXmlContent } from "../../../../shared/xmlEscape";

import {
  isModelRefusal,
  MODEL_REFUSAL_WARNING,
} from "@/ipc/utils/model_refusal";

import { escapecharehTags } from "./content";

const logger = log.scope("chat_stream_handlers");
export type AsyncIterableStream<T> = AsyncIterable<T> & ReadableStream<T>;

export function createEmptyTextStream(): AsyncIterableStream<
  TextStreamPart<ToolSet>
> {
  return new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      controller.close();
    },
  }) as AsyncIterableStream<TextStreamPart<ToolSet>>;
}

// Use escapeXmlAttr from shared/xmlEscape for XML escaping

// Safely parse an MCP tool key that combines server and tool names.
// We split on the LAST occurrence of "__" to avoid ambiguity if either
// side contains "__" as part of its sanitized name.
export function parseMcpToolKey(toolKey: string): {
  serverName: string;
  toolName: string;
} {
  const separator = "__";
  const lastIndex = toolKey.lastIndexOf(separator);
  if (lastIndex === -1) {
    return { serverName: "", toolName: toolKey };
  }
  const serverName = toolKey.slice(0, lastIndex);
  const toolName = toolKey.slice(lastIndex + separator.length);
  return { serverName, toolName };
}

// Helper function to process stream chunks
export async function processStreamChunks({
  fullStream,
  fullResponse,
  abortController,
  chatId,
  processResponseChunkUpdate,
  includeReasoning = true,
}: {
  fullStream: AsyncIterableStream<TextStreamPart<ToolSet>>;
  fullResponse: string;
  abortController: AbortController;
  chatId: number;
  processResponseChunkUpdate: (params: {
    fullResponse: string;
  }) => Promise<string>;
  includeReasoning?: boolean;
}): Promise<{
  fullResponse: string;
  incrementalResponse: string;
  modelRefused: boolean;
}> {
  const responseBeforeStream = fullResponse;
  let incrementalResponse = "";
  let inThinkingBlock = false;
  let modelRefused = false;

  for await (const part of fullStream) {
    let chunk = "";
    if (
      inThinkingBlock &&
      !["reasoning-delta", "reasoning-end", "reasoning-start"].includes(
        part.type,
      )
    ) {
      chunk = "</think>";
      inThinkingBlock = false;
    }
    if (isModelRefusal(part)) {
      // Anthropic returns Fable classifier refusals as successful responses.
      // A refusal can arrive after partial output, which Anthropic documents as
      // incomplete, so replace this stream's output with a persisted warning.
      fullResponse = responseBeforeStream;
      incrementalResponse = "";
      chunk = MODEL_REFUSAL_WARNING;
      modelRefused = true;
    } else if (part.type === "text-delta") {
      chunk += part.text;
    } else if (part.type === "reasoning-delta" && includeReasoning) {
      if (!inThinkingBlock) {
        chunk = "<think>";
        inThinkingBlock = true;
      }

      chunk += escapecharehTags(part.text);
    } else if (part.type === "tool-call") {
      const { serverName, toolName } = parseMcpToolKey(part.toolName);
      const content = escapecharehTags(JSON.stringify(part.input));
      chunk = `<chareh-mcp-tool-call server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(part.toolCallId)}">\n${content}\n</chareh-mcp-tool-call>\n`;
    } else if (part.type === "tool-result") {
      const { serverName, toolName } = parseMcpToolKey(part.toolName);
      const content = escapeXmlContent(part.output);
      chunk = `<chareh-mcp-tool-result server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(part.toolCallId)}">\n${content}\n</chareh-mcp-tool-result>\n`;
    } else if (part.type === "tool-error") {
      // Emit an errored result so the merged card terminates in an error
      // state instead of staying on "Running".
      const { serverName, toolName } = parseMcpToolKey(part.toolName);
      const message =
        part.error instanceof Error ? part.error.message : String(part.error);
      const content = escapeXmlContent(
        sanitizeMcpToolResult(message).serialized,
      );
      chunk = `<chareh-mcp-tool-result server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(part.toolCallId)}" is-error="true">\n${content}\n</chareh-mcp-tool-result>\n`;
    }

    if (!chunk) {
      continue;
    }

    fullResponse += chunk;
    incrementalResponse += chunk;
    fullResponse = cleanFullResponse(fullResponse);
    fullResponse = await processResponseChunkUpdate({
      fullResponse,
    });

    // If the stream was aborted, exit early
    if (abortController.signal.aborted) {
      logger.log(`Stream for chat ${chatId} was aborted`);
      break;
    }

    if (modelRefused) {
      break;
    }
  }

  return { fullResponse, incrementalResponse, modelRefused };
}
