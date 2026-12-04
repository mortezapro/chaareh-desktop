import { and, eq } from "drizzle-orm";
import { safeStorage } from "electron";
import { mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { db, getDatabasePath } from "@/db";
import { apps, projectDatabaseConnections } from "@/db/schema";
import { getcharehAppPath } from "@/paths/paths";
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";
import { DatabaseConnectionSchema } from "@/ipc/types/database";
import type {
  DatabaseConnectionConfig,
  DatabaseEnvironment,
} from "@/shared/project_database";
import { databaseTarget } from "@/shared/project_database";
import { executeDatabase, introspectDatabase, sqliteRequest } from "./adapter";
import { setupDatabaseProject, removeDatabaseEnvironment } from "./setup";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import { isDatabaseSchemaChange } from "./sql_safety";
import { recoverDatabaseTestSession } from "./test_recovery";

const whereConnection = (appId: number, environment: DatabaseEnvironment) =>
  and(
    eq(projectDatabaseConnections.appId, appId),
    eq(projectDatabaseConnections.environment, environment),
  );
export async function getDatabaseApp(appId: number) {
  const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
  if (!app)
    throw new charehError("Project not found", charehErrorKind.NotFound);
  return app;
}
export async function listDatabaseConnections(appId: number) {
  const app = await getDatabaseApp(appId);
  const rows = await db
    .select()
    .from(projectDatabaseConnections)
    .where(eq(projectDatabaseConnections.appId, appId));
  return {
    connections: rows.map((row) => ({
      environment: row.environment,
      config: row.config,
      hasPassword: Boolean(row.encryptedPassword),
    })),
    needsReconnect:
      !rows.some((row) => row.environment === "development") &&
      Boolean(app.databaseNeedsReconnect || app.neonProjectId),
  };
}
export async function getDatabaseConnection(
  appId: number,
  environment: DatabaseEnvironment = "development",
): Promise<DatabaseConnectionConfig | undefined> {
  const [row] = await db
    .select()
    .from(projectDatabaseConnections)
    .where(whereConnection(appId, environment));
  if (!row) return;
  try {
    const config = {
      ...row.config,
      ...(row.encryptedPassword
        ? {
            password: safeStorage.decryptString(
              Buffer.from(row.encryptedPassword, "base64"),
            ),
          }
        : {}),
    };
    if (config.provider === "sqlite" && environment !== "production")
      config.filename = path.resolve(
        getcharehAppPath((await getDatabaseApp(appId)).path),
        config.filename!,
      );
    return config;
  } catch {
    throw new charehError(
      "Database password cannot be decrypted. Re-enter it in Database settings.",
      charehErrorKind.Precondition,
    );
  }
}
export async function resolveDatabaseConfig(
  appId: number,
  input: DatabaseConnectionConfig,
  environment: DatabaseEnvironment,
): Promise<DatabaseConnectionConfig> {
  const config = DatabaseConnectionSchema.parse(input);
  const app = await getDatabaseApp(appId);
  const rows = await db
    .select()
    .from(projectDatabaseConnections)
    .where(eq(projectDatabaseConnections.appId, appId));
  if (
    rows.some(
      (row) =>
        row.environment !== environment &&
        row.config.provider !== config.provider,
    )
  )
    throw new charehError(
      "All environments must use the same database engine. Disconnect the other environments first.",
      charehErrorKind.Conflict,
    );
  if (config.provider === "sqlite") {
    if (environment === "production") {
      if (
        !config.filename!.startsWith("/data/") ||
        config.filename!.split(/[\\/]/).includes("..")
      )
        throw new charehError(
          "Production SQLite must use an absolute path under /data on the deployment server.",
          charehErrorKind.Validation,
        );
      return { provider: "sqlite", filename: config.filename };
    }
    const filename = path.resolve(getcharehAppPath(app.path), config.filename!);
    await mkdir(path.dirname(filename), { recursive: true });
    const parent = await realpath(path.dirname(filename));
    const resolved = await realpath(filename).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT")
          return path.join(parent, path.basename(filename));
        throw error;
      },
    );
    const internal = await realpath(getDatabasePath()).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return path.resolve(getDatabasePath());
        throw error;
      },
    );
    if (
      path
        .relative(path.dirname(internal), resolved)
        .toLowerCase()
        .match(/^sqlite\.db(?:-(?:wal|shm))?$/)
    )
      throw new charehError(
        "The internal application database cannot be used as a project database.",
        charehErrorKind.Validation,
      );
    const root = await realpath(getcharehAppPath(app.path));
    const relative = path.relative(root, resolved);
    return {
      provider: "sqlite",
      filename:
        relative && !relative.startsWith("..") && !path.isAbsolute(relative)
          ? relative.split(path.sep).join("/")
          : resolved,
    };
  }
  if (config.password === undefined) {
    const previous = await getDatabaseConnection(appId, environment);
    if (
      previous &&
      databaseTarget(previous) === databaseTarget(config) &&
      previous.username === config.username
    )
      config.password = previous.password;
  }
  if (environment === "test") {
    for (const row of rows.filter((row) => row.environment !== "test")) {
      if (row.config.database?.toLowerCase() === config.database?.toLowerCase())
        throw new charehError(
          "Test and application databases must be different. Use a distinct database name to prevent host aliases from reaching the same database.",
          charehErrorKind.Validation,
        );
    }
  } else if (
    rows.some(
      (row) =>
        row.environment === "test" &&
        row.config.database?.toLowerCase() === config.database?.toLowerCase(),
    )
  )
    throw new charehError(
      "This database is already configured as the test database.",
      charehErrorKind.Validation,
    );
  return config;
}
export async function testDatabaseConnection(
  appId: number,
  input: DatabaseConnectionConfig,
  environment: DatabaseEnvironment,
) {
  const config = await resolveDatabaseConfig(appId, input, environment);
  try {
    if (config.provider === "sqlite" && environment !== "production")
      await sqliteRequest({
        filename: path.resolve(
          getcharehAppPath((await getDatabaseApp(appId)).path),
          config.filename!,
        ),
        create: true,
      });
    else if (config.provider === "sqlite")
      throw new charehError(
        "Production SQLite must be verified on the deployment server; it cannot be tested from this computer.",
        charehErrorKind.Precondition,
      );
    else await executeDatabase(config, "SELECT 1");
  } catch (error) {
    if (ischarehError(error)) throw error;
    throw new charehError(
      "Could not connect to the database. Check the address, credentials, TLS settings and server availability.",
      charehErrorKind.External,
    );
  }
  return config;
}
// Caller owns provider, app-path, repository-worktree and runtime-config claims.
export async function connectDatabase(
  appId: number,
  input: DatabaseConnectionConfig,
  environment: DatabaseEnvironment,
) {
  await recoverDatabaseTestSession(appId, { allowLegacyReconnect: true });
  const config =
    input.provider === "sqlite" && environment === "production"
      ? await resolveDatabaseConfig(appId, input, environment)
      : await testDatabaseConnection(appId, input, environment);
  const { password, ...publicConfig } = config;
  if (password && !safeStorage.isEncryptionAvailable())
    throw new charehError(
      "Secure password storage is unavailable on this system.",
      charehErrorKind.Precondition,
    );
  const encryptedPassword = password
    ? safeStorage.encryptString(password).toString("base64")
    : null;
  const app = await getDatabaseApp(appId);
  if (environment === "development")
    await setupDatabaseProject(getcharehAppPath(app.path), config);
  db.transaction((tx) => {
    tx.insert(projectDatabaseConnections)
      .values({ appId, environment, config: publicConfig, encryptedPassword })
      .onConflictDoUpdate({
        target: [
          projectDatabaseConnections.appId,
          projectDatabaseConnections.environment,
        ],
        set: { config: publicConfig, encryptedPassword },
      })
      .run();
    if (environment === "development")
      tx.update(apps)
        .set({ databaseNeedsReconnect: false })
        .where(eq(apps.id, appId))
        .run();
  });
  return { environment, config: publicConfig, hasPassword: Boolean(password) };
}
export async function disconnectDatabase(
  appId: number,
  environment: DatabaseEnvironment,
) {
  await recoverDatabaseTestSession(appId);
  const app = await getDatabaseApp(appId);
  if (environment === "development")
    await removeDatabaseEnvironment(getcharehAppPath(app.path));
  await db
    .delete(projectDatabaseConnections)
    .where(whereConnection(appId, environment));
}
export async function requireDatabaseConnection(
  appId: number,
  environment: DatabaseEnvironment = "development",
) {
  const config = await getDatabaseConnection(appId, environment);
  if (!config)
    throw new charehError(
      `Configure a ${environment} database in Database settings first.`,
      charehErrorKind.Precondition,
    );
  if (environment === "production" && config.provider === "sqlite")
    throw new charehError(
      "Production SQLite lives on the deployment server. Inspect it and apply migrations there using the project's database migration script.",
      charehErrorKind.Precondition,
    );
  return config;
}
export async function getProjectDatabaseSchema(
  appId: number,
  tableName?: string,
) {
  return introspectDatabase(await requireDatabaseConnection(appId), tableName);
}
export async function executeProjectSql(appId: number, query: string) {
  if (
    !query.trim() ||
    Buffer.byteLength(query) > 256_000 ||
    query.includes("\0")
  )
    throw new charehError(
      "SQL must contain between 1 and 256000 bytes and no null bytes.",
      charehErrorKind.Validation,
    );
  if (/\b__chareh_migrations\b/i.test(query))
    throw new charehError(
      "The migration ledger is managed by the application.",
      charehErrorKind.Validation,
    );
  return appOperationCoordinator.run(
    {
      appId,
      operation: "execute project SQL",
      resources: [
        readAppResource("app-path"),
        "provider",
        "repository-worktree",
      ],
      refuseWhenRecording: "execute SQL",
    },
    async () => {
      if (isDatabaseSchemaChange(query)) {
        const { applyProjectMigration } = await import("./migrations");
        return applyProjectMigration(appId, query);
      }
      return executeDatabase(await requireDatabaseConnection(appId), query);
    },
  );
}
export async function projectDatabasePrompt(
  appId: number,
  options: { readOnly?: boolean } = {},
): Promise<string> {
  const rows = await listDatabaseConnections(appId);
  const connection = rows.connections.find(
    (row) => row.environment === "development",
  );
  if (!connection && options.readOnly)
    return "No project database is connected. Database setup requires a writable implementation turn. Supported engines are SQLite, MySQL and PostgreSQL.";
  if (!connection)
    return "No project database is connected. Offer SQLite, MySQL or PostgreSQL using add_integration when persistence is needed. Only use the listed database providers. Auth and file storage are separate features.";
  const tools = options.readOnly
    ? "Inspect the schema with get_database_table_schema. Report required SQL changes without executing them."
    : "Use execute_sql and get_database_table_schema with this dialect.";
  return `The project uses ${connection.config.provider}. ${tools} Database access belongs in server-side code only; never put credentials or database drivers in browser code. For Vite, Nitro is already configured. Use server/database/client.ts and Drizzle schema in server/database/schema.ts. Keep schema declarations consistent with migrations. Never write or read database passwords through tools. Auth and file storage are not provided by the database integration. Database rollback is separate from Git rollback.`;
}
