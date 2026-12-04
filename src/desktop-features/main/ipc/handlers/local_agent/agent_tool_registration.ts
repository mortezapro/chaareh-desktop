import type { IpcMainInvokeEvent } from "electron";
import type { ToolSet } from "ai";
import log from "electron-log";
import type { UserSettings } from "@/lib/schemas";
import type { AgentContext } from "./tools/types";
import {
  buildAgentToolSet,
  shouldIncludeTool,
  type BuildAgentToolSetOptions,
} from "./tool_definitions";
import { writeFileTool } from "./tools/write_file";
import {
  buildExecuteSandboxScriptDescription,
  executeSandboxScriptTool,
} from "./tools/execute_sandbox_script";
import {
  collectMcpToolDefs,
  estimateMcpInlineTokens,
  getMcpInlineTokenThreshold,
  type McpToolDef,
} from "./tools/mcp_type_defs";
import { getMcpTools } from "./agent_mcp_tools";
const logger = log.scope("local_agent_handler");

/** Resolve capabilities once for this turn before tools are wrapped or advertised. */
export async function registerLocalAgentTools(
  event: IpcMainInvokeEvent,
  ctx: AgentContext,
  settings: UserSettings,
  buildOptions: BuildAgentToolSetOptions,
) {
  const { readOnly, planModeOnly, toolProfile } = buildOptions;
  const buildMode = toolProfile === "build";
  // Same inclusion predicate the tool-set builder uses for the write_file
  // tool, so the sandbox write host can never stay exposed in a turn where
  // the direct tool is filtered out.
  ctx.sandboxWriteFileHostEnabled = shouldIncludeTool(
    writeFileTool,
    ctx,
    buildOptions,
  );
  ctx.enableAppBlueprint = buildOptions.enableAppBlueprint;
  // search_mcp_tools.isEnabled reads this during the build, so set it up front
  // from the same predicate the builder uses. Off in read-only and plan mode.
  const mcpInSandboxEnabled =
    !buildMode &&
    !readOnly &&
    !planModeOnly &&
    shouldIncludeTool(executeSandboxScriptTool, ctx, buildOptions);
  ctx.mcpToolsEnabled = mcpInSandboxEnabled;

  // Collect MCP defs before building the tool set so the inline-vs-search
  // decision is available up front. The same defs build the description and
  // the sandbox capability map (via ctx.mcpToolDefs).
  let mcpDefs: McpToolDef[] = [];
  if (mcpInSandboxEnabled) {
    try {
      mcpDefs = await collectMcpToolDefs();
      ctx.mcpToolDefs = mcpDefs;
    } catch (e) {
      logger.warn("Failed to collect MCP tool defs", e);
    }
  }
  // When execute_sandbox_script is active, MCP tools become sandbox host
  // functions instead of individual LLM tools. Search mode (list tool names
  // and let the model fetch schemas on demand) is available if both of the
  // following are true:
  // 1) the tool search setting is on, and
  // 2) inlining every tool declaration would exceed the size threshold.
  // Otherwise inline every declaration in the description.
  ctx.isMcpToolSearchAvailable =
    mcpInSandboxEnabled &&
    !!settings.enableMcpToolSearch &&
    estimateMcpInlineTokens(mcpDefs) > getMcpInlineTokenThreshold();

  const agentTools = buildAgentToolSet(ctx, buildOptions);
  ctx.planningQuestionnaireAvailable =
    agentTools.planning_questionnaire != undefined;
  // search_mcp_tools returns full tool declarations, so it alone is enough for
  // search mode. If tool permissions removed it, fall back to inline and drop
  // the now-unused get_mcp_tool_schema tool.
  let useMcpToolSearch = ctx.isMcpToolSearchAvailable;
  if (useMcpToolSearch && agentTools.search_mcp_tools == undefined) {
    useMcpToolSearch = false;
    delete agentTools.get_mcp_tool_schema;
  }
  // get_mcp_tool_schema can also be removed by tool permissions on its own, so
  // only advertise it in the description when it actually registered.
  const hasGetSchemaTool = agentTools.get_mcp_tool_schema != undefined;
  const mcpToolsForRegistration: ToolSet =
    !buildMode && !readOnly && !planModeOnly && !mcpInSandboxEnabled
      ? await getMcpTools(event, ctx)
      : {};
  if (agentTools.execute_sandbox_script != undefined) {
    // Start with the file-inspection-only preamble so a failure in the MCP
    // build below still leaves usable docs.
    agentTools.execute_sandbox_script.description =
      await buildExecuteSandboxScriptDescription([], {
        useSearch: useMcpToolSearch,
        hasGetSchemaTool,
        includeWriteFile: ctx.sandboxWriteFileHostEnabled,
      });
    if (mcpInSandboxEnabled && mcpDefs.length > 0) {
      try {
        agentTools.execute_sandbox_script.description =
          await buildExecuteSandboxScriptDescription(mcpDefs, {
            useSearch: useMcpToolSearch,
            hasGetSchemaTool,
            includeWriteFile: ctx.sandboxWriteFileHostEnabled,
          });
      } catch (e) {
        logger.warn(
          "Failed to build dynamic execute_sandbox_script description",
          e,
        );
      }
    }
  }

  return { agentTools, mcpToolsForRegistration };
}
