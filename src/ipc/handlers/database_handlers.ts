import { databaseContracts } from "../types/database";
import { createTypedHandler } from "./base";
import {
  appOperationCoordinator,
  readAppResource,
} from "../services/app_operation_coordinator";
import {
  listDatabaseConnections,
  testDatabaseConnection,
  connectDatabase,
  disconnectDatabase,
  requireDatabaseConnection,
} from "@/project_database/service";
import { introspectDatabase } from "@/project_database/adapter";
import {
  previewProjectMigrations,
  applyProjectMigration,
} from "@/project_database/migrations";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

export function registerDatabaseHandlers() {
  createTypedHandler(databaseContracts.list, async (_event, { appId }) =>
    listDatabaseConnections(appId),
  );
  createTypedHandler(
    databaseContracts.testConnection,
    async (_event, { appId, config, environment }) =>
      appOperationCoordinator.run(
        {
          appId,
          operation: "test database connection",
          resources: [readAppResource("app-path"), readAppResource("provider")],
          refuseWhenRecording: "test the database connection",
        },
        async () => {
          await testDatabaseConnection(appId, config, environment);
          return { ok: true };
        },
      ),
  );
  createTypedHandler(
    databaseContracts.connect,
    async (_event, { appId, config, environment }) =>
      appOperationCoordinator.run(
        {
          appId,
          operation: "connect project database",
          resources: [
            readAppResource("app-path"),
            "provider",
            "repository-worktree",
            "runtime-config",
          ],
          refuseWhenRecording: "change the database",
        },
        () => connectDatabase(appId, config, environment),
      ),
  );
  createTypedHandler(
    databaseContracts.disconnect,
    async (_event, { appId, environment }) =>
      appOperationCoordinator.run(
        {
          appId,
          operation: "disconnect project database",
          resources: [
            readAppResource("app-path"),
            "provider",
            "runtime-config",
          ],
          refuseWhenRecording: "disconnect the database",
        },
        () => disconnectDatabase(appId, environment),
      ),
  );
  createTypedHandler(
    databaseContracts.schema,
    async (_event, { appId, environment, tableName }) =>
      appOperationCoordinator.run(
        {
          appId,
          operation: "inspect database schema",
          resources: [readAppResource("app-path"), readAppResource("provider")],
          refuseWhenRecording: "inspect the database schema",
        },
        async () =>
          introspectDatabase(
            await requireDatabaseConnection(appId, environment),
            tableName,
          ),
      ),
  );
  createTypedHandler(
    databaseContracts.previewMigrations,
    async (_event, { appId, environment }) =>
      previewProjectMigrations(appId, environment),
  );
  createTypedHandler(
    databaseContracts.applyMigration,
    async (_event, { appId, environment, checksum }) =>
      appOperationCoordinator.run(
        {
          appId,
          operation: "apply database migration",
          resources: [
            readAppResource("app-path"),
            "provider",
            "repository-worktree",
          ],
          refuseWhenRecording: "apply a migration",
        },
        async () => {
          const migration = (
            await previewProjectMigrations(appId, environment)
          ).find((item) => item.checksum === checksum);
          if (!migration)
            throw new charehError(
              "Migration not found",
              charehErrorKind.NotFound,
            );
          await applyProjectMigration(appId, migration.sql, environment);
        },
      ),
  );
}
