import { getProjectDatabaseSchema } from "@/project_database/service";
import { z } from "zod";
import {
  ToolDefinition,
  AgentContext,
  canUseLinkedDatabaseTools,
  escapeXmlAttr,
  escapeXmlContent,
} from "./types";

const getDatabaseTableSchemaSchema = z.object({
  tableName: z
    .string()
    .optional()
    .describe(
      "Optional table name to get schema for. If omitted, returns schema for all tables.",
    ),
});

export const getDatabaseTableSchemaTool: ToolDefinition<
  z.infer<typeof getDatabaseTableSchemaSchema>
> = {
  name: "get_database_table_schema",
  description:
    "Get database table schema as SQL/DDL in the connected database dialect. If tableName is provided, returns schema for that specific table and relevant constraints/indexes/triggers/policies. If omitted, returns schema for all public tables.",
  inputSchema: getDatabaseTableSchemaSchema,
  defaultConsent: "always",
  isEnabled: canUseLinkedDatabaseTools,

  getConsentPreview: (args) =>
    args.tableName
      ? `Get schema for table "${args.tableName}"`
      : "Get schema for all tables",

  execute: async (args, ctx: AgentContext) => {
    const tableAttr = args.tableName
      ? ` table="${escapeXmlAttr(args.tableName)}"`
      : "";

    const schema = await getProjectDatabaseSchema(ctx.appId, args.tableName);
    ctx.onXmlComplete(
      `<chareh-db-table-schema provider="${ctx.databaseProvider}"${tableAttr}>\n${escapeXmlContent(schema)}\n</chareh-db-table-schema>`,
    );
    return schema;
  },
};
