import path from "node:path";
import fs from "node:fs/promises";
import { detectFrameworkType } from "@/ipc/utils/framework_utils";
import { ensureNitroOnViteApp } from "@/ipc/utils/nitro_setup";
import { installPackages } from "@/ipc/processors/executeAddDependency";
import {
  readEnvVarsOrEmpty,
  serializeEnvFile,
  getEnvFilePath,
  readEnvFileIfExists,
} from "@/ipc/utils/app_env_var_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  databaseUrl,
  type DatabaseConnectionConfig,
} from "@/shared/project_database";
import { execGit } from "@/ipc/utils/git_utils";
import { migrationRunnerSource } from "./migration_runner";
import { assertMutationPathAllowed } from "@/ipc/utils/path_utils";

async function createUnlessPresent(filename: string, contents: string) {
  try {
    await fs.writeFile(filename, contents, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
export function databaseClientSource(
  provider: DatabaseConnectionConfig["provider"],
): string {
  const imports =
    provider === "sqlite"
      ? 'import Database from "better-sqlite3";\nimport { drizzle } from "drizzle-orm/better-sqlite3";\nimport { mkdirSync } from "node:fs";\nimport { dirname } from "node:path";'
      : provider === "mysql"
        ? 'import mysql from "mysql2/promise";\nimport { drizzle } from "drizzle-orm/mysql2";'
        : 'import pg from "pg";\nimport { drizzle } from "drizzle-orm/node-postgres";';
  const connection =
    provider === "sqlite"
      ? 'mkdirSync(dirname(url), { recursive: true });\nconst client = new Database(url);\nclient.pragma("foreign_keys = ON");\nclient.pragma("journal_mode = WAL");\nexport const database = drizzle(client, { schema });'
      : provider === "mysql"
        ? 'const client = mysql.createPool({ uri: url, ssl, connectionLimit: 5 });\nexport const database = drizzle(client, { schema, mode: "default" });'
        : "const client = new pg.Pool({ connectionString: url, ssl, max: 5 });\nexport const database = drizzle(client, { schema });";
  return `${imports}\nimport * as schema from "./schema";\nconst url = process.env.DATABASE_URL;\nif (!url) throw new Error("DATABASE_URL is required");\n${provider === "sqlite" ? "" : 'const ssl = process.env.DATABASE_TLS === "true" ? { rejectUnauthorized: true, ...(process.env.DATABASE_CA_BASE64 ? { ca: Buffer.from(process.env.DATABASE_CA_BASE64, "base64").toString("utf8") } : {}) } : undefined;\n'}${connection}\n`;
}
// Caller owns the project's worktree and runtime configuration.
export async function setupDatabaseProject(
  appPath: string,
  config: DatabaseConnectionConfig,
) {
  for (const relativePath of [
    "server/database/client.ts",
    "server/database/schema.ts",
    "database/migrate.mjs",
    "package.json",
    ".gitignore",
    ".env.local",
  ])
    await assertMutationPathAllowed({ appPath, relativePath });
  const trackedEnv = await execGit(["ls-files", "--", ".env.local"], appPath);
  if (trackedEnv.exitCode !== 0 || trackedEnv.stdout.trim())
    throw new charehError(
      "Remove .env.local from Git tracking before configuring database credentials.",
      charehErrorKind.Precondition,
    );
  const framework = await detectFrameworkType(appPath);
  if (framework === "vite") await ensureNitroOnViteApp(appPath);
  else if (framework !== "vite-nitro" && framework !== "nextjs")
    throw new charehError(
      "Database setup supports Vite/Nitro and Next.js projects.",
      charehErrorKind.Precondition,
    );
  const driver =
    config.provider === "sqlite"
      ? "better-sqlite3"
      : config.provider === "mysql"
        ? "mysql2"
        : "pg";
  await installPackages({
    appPath,
    packages: [
      "drizzle-orm",
      driver,
      ...(config.provider === "sqlite"
        ? ["@types/better-sqlite3"]
        : config.provider === "postgres"
          ? ["@types/pg"]
          : []),
    ],
  });
  await fs.mkdir(path.join(appPath, "server/database"), { recursive: true });
  await fs.mkdir(path.join(appPath, "database/migrations"), {
    recursive: true,
  });
  const clientPath = path.join(appPath, "server/database/client.ts");
  const clientSource = databaseClientSource(config.provider);
  try {
    const existing = await fs.readFile(clientPath, "utf8");
    if (existing !== clientSource)
      throw new charehError(
        "server/database/client.ts already exists with custom code. Review and adapt it before changing the database engine.",
        charehErrorKind.Conflict,
      );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await createUnlessPresent(clientPath, clientSource);
  await createUnlessPresent(
    path.join(appPath, "server/database/schema.ts"),
    `// Drizzle ${config.provider} schema. Keep this file consistent with database/migrations.\nexport {};\n`,
  );
  await createUnlessPresent(
    path.join(appPath, "database/migrate.mjs"),
    migrationRunnerSource(config.provider),
  );
  await fs.mkdir(path.join(appPath, "database/migrations", config.provider), {
    recursive: true,
  });
  const manifestPath = path.join(appPath, "package.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  manifest.scripts ??= {};
  manifest.scripts["db:migrate"] ??= "node database/migrate.mjs";
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  const env = await readEnvVarsOrEmpty({ appPath });
  for (const [key, value] of Object.entries({
    DATABASE_URL: databaseUrl(config),
    DATABASE_TLS: String(Boolean(config.tls)),
    DATABASE_CA_BASE64: config.ca
      ? Buffer.from(config.ca).toString("base64")
      : "",
  })) {
    const previous = env.find((entry) => entry.key === key);
    if (previous) previous.value = value;
    else env.push({ key, value });
  }
  const gitignore = path.join(appPath, ".gitignore");
  const existingIgnore = await fs
    .readFile(gitignore, "utf8")
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
  const patterns = [
    ".env.local",
    ".env*.local",
    "data/",
    "*.sqlite",
    "*.sqlite-*",
    "*.db",
    "*.db-*",
  ];
  const missing = patterns.filter(
    (pattern) => !existingIgnore.split(/\r?\n/).includes(pattern),
  );
  if (missing.length)
    await fs.appendFile(
      gitignore,
      "\n# Database credentials and local data\n" + missing.join("\n") + "\n",
    );
  await fs.writeFile(getEnvFilePath({ appPath }), serializeEnvFile(env), {
    mode: 0o600,
  });
}

export async function removeDatabaseEnvironment(appPath: string) {
  await assertMutationPathAllowed({ appPath, relativePath: ".env.local" });
  if ((await readEnvFileIfExists({ appPath })) === null) return;
  const variables = (await readEnvVarsOrEmpty({ appPath })).filter(
    (entry) =>
      !["DATABASE_URL", "DATABASE_TLS", "DATABASE_CA_BASE64"].includes(
        entry.key,
      ),
  );
  await fs.writeFile(getEnvFilePath({ appPath }), serializeEnvFile(variables), {
    mode: 0o600,
  });
}
