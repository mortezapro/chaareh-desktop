import type { DatabaseConnectionConfig } from "@/shared/project_database";
import { databaseUrl } from "@/shared/project_database";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { getDatabaseConnection, listDatabaseConnections } from "./service";

export function validateDeploymentDatabase(
  config: DatabaseConnectionConfig,
  target: "vercel" | "coolify" | "other",
) {
  if (config.provider === "sqlite") {
    if (target !== "coolify")
      throw new charehError(
        "SQLite requires a Node server with verified persistent storage. It cannot be deployed to this target.",
        charehErrorKind.Precondition,
      );
    if (!config.filename?.startsWith("/data/"))
      throw new charehError(
        "Set the production SQLite path under /data and configure a persistent volume mounted at /data in Coolify.",
        charehErrorKind.Precondition,
      );
  } else if (
    /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|::1|\[::1\])$/i.test(
      config.host ?? "",
    )
  ) {
    throw new charehError(
      "Use a database host reachable from the deployment server, not this computer's localhost.",
      charehErrorKind.Precondition,
    );
  }
}
export async function deploymentDatabaseEnv(
  appId: number,
  target: "vercel" | "coolify" | "other",
) {
  const { connections, needsReconnect } = await listDatabaseConnections(appId);
  if (needsReconnect) {
    throw new charehError(
      "Reconnect the project's database before deploying.",
      charehErrorKind.Precondition,
    );
  }
  if (!connections.some(({ environment }) => environment === "development"))
    return [];
  const production = await getDatabaseConnection(appId, "production");
  if (!production)
    throw new charehError(
      "Configure a production database before deploying this project.",
      charehErrorKind.Precondition,
    );
  validateDeploymentDatabase(production, target);
  return Object.entries({
    DATABASE_URL: databaseUrl(production),
    DATABASE_TLS: String(Boolean(production.tls)),
    DATABASE_CA_BASE64: production.ca
      ? Buffer.from(production.ca).toString("base64")
      : "",
  }).map(([key, value]) => ({ key, value }));
}
