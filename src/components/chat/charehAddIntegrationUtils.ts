import type { ProjectDatabaseProvider } from "@/shared/project_database";
export type CompletedIntegrationProvider = ProjectDatabaseProvider | null;
export function getCompletedIntegrationProvider(
  app:
    | {
        databaseProvider?: ProjectDatabaseProvider | null;
        neonProjectId?: string | null;
      }
    | null
    | undefined,
): CompletedIntegrationProvider {
  return app?.databaseProvider ?? null;
}
