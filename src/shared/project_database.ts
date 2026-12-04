export const DATABASE_PROVIDERS = ["sqlite", "mysql", "postgres"] as const;
export type ProjectDatabaseProvider = (typeof DATABASE_PROVIDERS)[number];
export const DATABASE_ENVIRONMENTS = [
  "development",
  "production",
  "test",
] as const;
export type DatabaseEnvironment = (typeof DATABASE_ENVIRONMENTS)[number];

export interface DatabaseConnectionConfig {
  provider: ProjectDatabaseProvider;
  filename?: string;
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  tls?: boolean;
  ca?: string;
}

export function databaseTarget(config: DatabaseConnectionConfig): string {
  return config.provider === "sqlite"
    ? `sqlite:${config.filename}`
    : `${config.provider}:${config.host?.toLowerCase()}:${config.port ?? (config.provider === "mysql" ? 3306 : 5432)}/${config.database}`;
}

export function databaseUrl(config: DatabaseConnectionConfig): string {
  if (config.provider === "sqlite") return config.filename ?? "data/app.sqlite";
  const url = new URL(
    `${config.provider === "postgres" ? "postgresql" : "mysql"}://localhost`,
  );
  const host = config.host ?? "localhost";
  url.hostname =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  url.port = String(config.port ?? (config.provider === "mysql" ? 3306 : 5432));
  url.username = config.username ?? "";
  url.password = config.password ?? "";
  url.pathname = `/${encodeURIComponent(config.database ?? "")}`;
  return url.toString();
}
