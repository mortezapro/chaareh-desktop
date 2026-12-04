import type { ProjectDatabaseProvider } from "./project_database";
export type DatabaseProvider = ProjectDatabaseProvider;
type DatabaseProviderState = {
  databaseProvider?: DatabaseProvider | null;
  hasNeonProject?: boolean;
};
export function resolveLinkedDatabaseProvider(
  state: DatabaseProviderState,
): DatabaseProvider | undefined {
  return state.databaseProvider ?? undefined;
}
export type DatabasePromptState =
  | DatabaseProvider
  | "database-disconnected"
  | "none";
export function resolveRootDatabasePromptState(
  state: DatabaseProviderState & {
    credentialsAvailable?: boolean;
    neonCredentialsAvailable?: boolean;
  },
): DatabasePromptState {
  return state.databaseProvider
    ? state.credentialsAvailable === false
      ? "database-disconnected"
      : state.databaseProvider
    : "none";
}
