import { readSettings } from "@/main/settings";

export type ImplementerCapabilityApp = {
  databaseProvider?:
    | import("@/shared/project_database").ProjectDatabaseProvider
    | null;
};

export function resolveImplementerCapabilityState(
  app: ImplementerCapabilityApp,
  settings: ReturnType<typeof readSettings>,
) {
  const provider = app.databaseProvider;
  return {
    provider,

    providerMetadataReadAvailable: false,
    databaseSchemaReadAvailable:
      Boolean(provider) &&
      settings.agentToolConsents?.["get_database_table_schema"] !== "never",
    readGuideAvailable: settings.agentToolConsents?.["read_guide"] !== "never",
  };
}
