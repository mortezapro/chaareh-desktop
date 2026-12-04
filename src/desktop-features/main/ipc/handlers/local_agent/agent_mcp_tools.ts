import type { IpcMainInvokeEvent } from "electron";
import type { ToolSet, ToolExecutionOptions } from "ai";
import log from "electron-log";
import { jsonSchema } from "@ai-sdk/provider-utils";
import { db } from "@/db";
import { mcpServers } from "@/db/schema";
import { eq } from "drizzle-orm";
import { mcpManager } from "@/ipc/utils/mcp_manager";
import { requireMcpToolConsent } from "@/ipc/utils/mcp_consent";
import { buildMcpAutoApprove } from "./mcp_auto_consent";
import { parseMcpToolKey, sanitizeMcpName } from "@/ipc/utils/mcp_tool_utils";
import { sanitizeMcpToolResult } from "@/ipc/utils/mcp_result_sanitizer";
import { executeBackendPluginMcpTool } from "@/ipc/shared/backend_plugin_client";
import { readSettings } from "@/main/settings";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { withTrackedMutation } from "./subagents/mutation_activity_tracker";
import {
  collectMcpToolDefs,
  redactManagedMcpArgs,
} from "./tools/mcp_type_defs";
import {
  type AgentContext,
  escapeXmlAttr,
  escapeXmlContent,
} from "./tools/types";
const logger = log.scope("local_agent_handler");

/**
 * Build a ToolSet from the user's enabled MCP servers, exposing each MCP
 * tool to the LLM as an individually-registered tool. Used only when the
 * sandbox-script experiment is OFF — when ON, MCP tools are instead
 * exposed as host functions inside `execute_sandbox_script` (see the
 * caller for the branching logic).
 *
 * Mirrors the consent flow + XML emission of the sandbox capability
 * map: every call requires user consent, emits a
 * `<chareh-mcp-tool-call>` / `<chareh-mcp-tool-result>` pair for the UI,
 * and surfaces tool errors as `<chareh-output type="error">`.
 */
export async function getMcpTools(
  event: IpcMainInvokeEvent,
  ctx: AgentContext,
): Promise<ToolSet> {
  const mcpToolSet: ToolSet = {};

  try {
    const servers = await db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.enabled, true as any));

    for (const s of servers) {
      // One bad server (e.g. unconnected OAuth) must not strip tools
      // from every later enabled server in the same agent run.
      const toolSet = await (async () => {
        try {
          const client = await mcpManager.getClient(s.id);
          return await client.tools();
        } catch (e) {
          logger.warn(
            `Failed to load tools for MCP server ${s.id} (${s.name})`,
            e,
          );
          return null;
        }
      })();
      if (!toolSet) continue;

      for (const [name, mcpTool] of Object.entries(toolSet)) {
        const key = `${sanitizeMcpName(s.name || "")}__${sanitizeMcpName(name)}`;

        mcpToolSet[key] = {
          description: mcpTool.description,
          inputSchema: mcpTool.inputSchema,
          execute: async (args: unknown, execCtx: ToolExecutionOptions) => {
            const { serverName, toolName } = parseMcpToolKey(key);
            const callId = execCtx.toolCallId;
            let callEmitted = false;
            try {
              const inputPreview =
                typeof args === "string"
                  ? args
                  : Array.isArray(args)
                    ? args.join(" ")
                    : JSON.stringify(args).slice(0, 500);

              const autoApprove = buildMcpAutoApprove({
                settings: readSettings(),
                ischarehPro: ctx.ischarehPro,
                freeModelMode: ctx.freeModelMode,
                chatId: ctx.chatId,
                serverName: s.name,
                toolName: name,
                toolDescription: mcpTool.description,
                inputSchema: mcpTool.inputSchema,
                args,
              });

              const { approved, autoApprovedReason } =
                await requireMcpToolConsent(event, {
                  serverId: s.id,
                  serverName: s.name,
                  toolName: name,
                  toolDescription: mcpTool.description,
                  inputPreview,
                  chatId: ctx.chatId,
                  autoApprove,
                  abortSignal: ctx.abortSignal,
                });

              if (!approved)
                throw new charehError(
                  `User declined running tool ${key}`,
                  charehErrorKind.UserCancelled,
                );

              // Emit XML for UI (MCP tools don't stream, so use onXmlComplete directly)
              const content = JSON.stringify(args, null, 2);
              const autoApprovedAttr = autoApprovedReason
                ? ` auto-approved-reason="${escapeXmlAttr(autoApprovedReason)}"`
                : "";
              ctx.onXmlComplete(
                `<chareh-mcp-tool-call server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(callId)}"${autoApprovedAttr}>\n${escapeXmlContent(content)}\n</chareh-mcp-tool-call>`,
              );
              callEmitted = true;

              const res = await withTrackedMutation(ctx, async () => {
                return mcpTool.execute(args, execCtx);
              });
              ctx.mcpToolRan = true;
              const safeResult = sanitizeMcpToolResult(res);

              ctx.onXmlComplete(
                `<chareh-mcp-tool-result server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(callId)}">\n${escapeXmlContent(safeResult.serialized)}\n</chareh-mcp-tool-result>`,
              );

              return safeResult.serialized;
            } catch (error) {
              const errorMessage =
                error instanceof Error ? error.message : String(error);
              const errorStack =
                error instanceof Error && error.stack ? error.stack : "";
              const safeErrorMessage =
                sanitizeMcpToolResult(errorMessage).serialized;
              const safeErrorDetails = sanitizeMcpToolResult(
                errorStack || errorMessage,
              ).serialized;
              // Terminate the merged card in an error state instead of leaving
              // it stuck on "Running" (only when its call card was emitted).
              if (callEmitted) {
                ctx.onXmlComplete(
                  `<chareh-mcp-tool-result server="${escapeXmlAttr(serverName)}" tool="${escapeXmlAttr(toolName)}" call-id="${escapeXmlAttr(callId)}" is-error="true">\n${escapeXmlContent(safeErrorMessage)}\n</chareh-mcp-tool-result>`,
                );
              }
              ctx.onXmlComplete(
                `<chareh-output type="error" message="MCP tool '${key}' failed: ${escapeXmlAttr(safeErrorMessage)}">${escapeXmlContent(safeErrorDetails)}</chareh-output>`,
              );
              throw error;
            }
          },
        };
      }
    }
  } catch (e) {
    logger.warn("Failed building MCP toolset for local-agent", e);
  }

  // The non-sandbox agent path receives the same managed backend tools. Tool
  // execution still passes through the regular consent UI before the backend
  // enforces consent a second time.
  try {
    const managedDefs = (await collectMcpToolDefs()).filter(
      (d) => d.managedBackend,
    );
    for (const def of managedDefs) {
      mcpToolSet[def.toolKey] = {
        description: def.description,
        inputSchema: jsonSchema(def.inputSchema),
        execute: async (args: unknown, execCtx: ToolExecutionOptions) => {
          const displayArgs = redactManagedMcpArgs(def.toolName, args ?? {});
          const inputPreview = JSON.stringify(displayArgs).slice(0, 500);
          const { approved, autoApprovedReason } = await requireMcpToolConsent(
            event,
            {
              serverId: 0,
              serverName: def.serverName,
              toolName: def.toolName,
              toolDescription: def.description,
              inputPreview,
              chatId: ctx.chatId,
              abortSignal: ctx.abortSignal,
            },
          );
          if (!approved)
            throw new charehError(
              `User declined running tool ${def.toolKey}`,
              charehErrorKind.UserCancelled,
            );
          const callId = execCtx.toolCallId;
          const autoApprovedAttr = autoApprovedReason
            ? ` auto-approved-reason="${escapeXmlAttr(autoApprovedReason)}"`
            : "";
          ctx.onXmlComplete(
            `<chareh-mcp-tool-call server="${escapeXmlAttr(def.serverName)}" tool="${escapeXmlAttr(def.toolName)}" call-id="${escapeXmlAttr(callId)}"${autoApprovedAttr}>\n${escapeXmlContent(JSON.stringify(displayArgs, null, 2))}\n</chareh-mcp-tool-call>`,
          );
          const result = await executeBackendPluginMcpTool(
            def.toolName,
            (args ?? {}) as Record<string, unknown>,
          );
          ctx.mcpToolRan = true;
          const safe = sanitizeMcpToolResult(result);
          ctx.onXmlComplete(
            `<chareh-mcp-tool-result server="${escapeXmlAttr(def.serverName)}" tool="${escapeXmlAttr(def.toolName)}" call-id="${escapeXmlAttr(callId)}">\n${escapeXmlContent(safe.serialized)}\n</chareh-mcp-tool-result>`,
          );
          return safe.value;
        },
      };
    }
  } catch (e) {
    logger.warn("Failed building managed backend MCP toolset", e);
  }

  return mcpToolSet;
}
