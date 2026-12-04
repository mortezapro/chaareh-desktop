import type { ProjectDatabaseProvider } from "@/shared/project_database";
import {
  doesSqlDeleteData,
  doesSqlMutateSchema,
} from "@/lib/sqlSchemaMutation";

export function databaseSqlConsent(
  query: string,
  provider?: ProjectDatabaseProvider | null,
) {
  // The PostgreSQL classifier cannot prove the safety of another dialect.
  return {
    sqlMutatesSchema: provider !== "postgres" || doesSqlMutateSchema(query),
    sqlDeletesData: provider !== "postgres" || doesSqlDeleteData(query),
  };
}
export function isDatabaseSchemaChange(query: string): boolean {
  return (
    doesSqlMutateSchema(query) ||
    /^\s*(?:\/\*[\s\S]*?\*\/\s*|--[^\n]*\n\s*)*(?:create|alter|drop|rename|reindex)\b/i.test(
      query,
    )
  );
}
