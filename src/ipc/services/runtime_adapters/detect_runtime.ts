import fs from "node:fs/promises";
import path from "node:path";
import {
  RuntimeAdapterConfigSchema,
  type RuntimeAdapterConfig,
  type RuntimeFramework,
} from "../../../shared/runtime_adapter";
import { charehError, charehErrorKind } from "../../../errors/chareh_error";

export interface DetectedRuntime {
  framework: RuntimeFramework;
  label: string;
  requiresNode: boolean;
  cwd: string;
  project?: string;
  entrypoint?: string;
  factory?: boolean;
  reload?: boolean;
  appDirectory?: string;
  vite?: boolean;
  packageManager?: "npm" | "pnpm" | "yarn";
}

const labels: Record<RuntimeFramework, string> = {
  node: "Node.js",
  laravel: "Laravel",
  aspnet: "ASP.NET Core",
  django: "Django",
  fastapi: "FastAPI",
  flask: "Flask",
  starlette: "Starlette",
};

export function runtimePrecondition(message: string): charehError {
  return new charehError(message, charehErrorKind.Precondition);
}

export async function runtimeFileExists(file: string): Promise<boolean> {
  try {
    return (await fs.stat(file)).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function readRuntimeFile(file: string): Promise<string | null> {
  try {
    const info = await fs.stat(file);
    if (!info.isFile() || info.size > 1024 * 1024)
      throw runtimePrecondition(
        `Runtime manifest is not a file or exceeds 1 MiB: ${file}`,
      );
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function containedRuntimePath(
  root: string,
  relative: string,
): Promise<string> {
  const base = await fs.realpath(root);
  if (path.isAbsolute(relative) || /^[A-Za-z]:|\\/.test(relative))
    throw runtimePrecondition("Runtime paths must be relative to the project.");
  const target = await fs.realpath(path.resolve(base, relative));
  const difference = path.relative(base, target);
  if (
    difference === ".." ||
    difference.startsWith(`..${path.sep}`) ||
    path.isAbsolute(difference)
  ) {
    throw runtimePrecondition(
      "Runtime paths and symlinks must stay inside the project.",
    );
  }
  return target;
}

async function jsonFile(file: string): Promise<Record<string, any> | null> {
  const content = await readRuntimeFile(file);
  if (content === null) return null;
  try {
    return JSON.parse(content);
  } catch {
    throw runtimePrecondition(`Invalid JSON in ${file}`);
  }
}

async function webProjects(
  cwd: string,
  depth = 0,
  maxDepth = 2,
): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(cwd, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  if (entries.length > 2000)
    throw runtimePrecondition(
      "Too many project entries. Set .chareh/runtime.json workingDirectory explicitly.",
    );
  const projects: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isFile() && entry.name.endsWith(".csproj")) {
      const file = path.join(cwd, entry.name);
      if (
        /\bSdk\s*=\s*["']Microsoft\.NET\.Sdk\.Web["']/i.test(
          (await readRuntimeFile(file)) || "",
        )
      )
        projects.push(file);
    }
  }
  if (projects.length > 0) return projects;
  for (const entry of entries) {
    if (
      depth < maxDepth &&
      entry.isDirectory() &&
      !/^(?:\.|node_modules$|vendor$|bin$|obj$|venv$|wwwroot$|public$|__pycache__$|tests?$)/i.test(
        entry.name,
      )
    ) {
      projects.push(
        ...(await webProjects(path.join(cwd, entry.name), depth + 1, maxDepth)),
      );
    }
  }
  return projects;
}

export async function detectRuntime(appPath: string): Promise<DetectedRuntime> {
  const configText = await readRuntimeFile(
    path.join(appPath, ".chareh", "runtime.json"),
  );
  let config: RuntimeAdapterConfig | undefined;
  if (configText !== null) {
    try {
      config = RuntimeAdapterConfigSchema.parse(JSON.parse(configText));
    } catch {
      throw runtimePrecondition(
        "Invalid .chareh/runtime.json. Set framework and optional workingDirectory, project, entrypoint, factory.",
      );
    }
  }
  const cwd = config?.workingDirectory
    ? await containedRuntimePath(appPath, config.workingDirectory)
    : appPath;
  const result = (
    framework: RuntimeFramework,
    extra: Partial<DetectedRuntime> = {},
  ): DetectedRuntime => ({
    framework,
    label: labels[framework],
    requiresNode: framework === "node",
    cwd,
    reload: config?.reload ?? true,
    ...extra,
  });
  if (config?.framework === "node") return result("node");
  const composer = await jsonFile(path.join(cwd, "composer.json"));
  if (
    config?.framework === "laravel" ||
    (!config && composer?.require?.["laravel/framework"])
  ) {
    if ((await readRuntimeFile(path.join(cwd, "artisan"))) === null)
      throw runtimePrecondition(
        "Laravel artisan was not found in the runtime working directory.",
      );
    const pkg = await jsonFile(path.join(cwd, "package.json"));
    const vite = !!(pkg?.devDependencies?.vite || pkg?.dependencies?.vite);
    const declared =
      typeof pkg?.packageManager === "string"
        ? pkg.packageManager.split("@")[0]
        : undefined;
    const packageManager =
      declared === "pnpm" || declared === "yarn" || declared === "npm"
        ? declared
        : (await runtimeFileExists(path.join(cwd, "pnpm-lock.yaml")))
          ? "pnpm"
          : (await runtimeFileExists(path.join(cwd, "yarn.lock")))
            ? "yarn"
            : "npm";
    return result("laravel", { vite, requiresNode: vite, packageManager });
  }
  if (config?.framework === "aspnet" || !config) {
    const projects = config?.project
      ? [await containedRuntimePath(cwd, config.project)]
      : await webProjects(
          cwd,
          0,
          !config && (await runtimeFileExists(path.join(cwd, "package.json")))
            ? 0
            : 2,
        );
    if (projects.length > 1)
      throw runtimePrecondition(
        'Multiple ASP.NET Core web projects found. Select one with {"framework":"aspnet","project":"src/Web/Web.csproj"} in .chareh/runtime.json.',
      );
    if (projects.length === 1) {
      if (
        !projects[0].endsWith(".csproj") ||
        !/Microsoft\.NET\.Sdk\.Web/.test(
          (await readRuntimeFile(projects[0])) || "",
        )
      )
        throw runtimePrecondition(
          "The selected project must be an ASP.NET Core Web SDK .csproj.",
        );
      return result("aspnet", {
        project: projects[0],
        cwd: path.dirname(projects[0]),
      });
    }
    if (config?.framework === "aspnet")
      throw runtimePrecondition("No ASP.NET Core Web SDK project found.");
  }
  if (
    config?.framework === "django" ||
    (!config && (await readRuntimeFile(path.join(cwd, "manage.py"))) !== null)
  ) {
    if ((await readRuntimeFile(path.join(cwd, "manage.py"))) === null)
      throw runtimePrecondition("Django manage.py was not found.");
    return result("django");
  }
  const pythonFrameworks = ["fastapi", "flask", "starlette"];
  if (
    config &&
    pythonFrameworks.includes(config.framework) &&
    config.entrypoint
  ) {
    return result(config.framework, {
      entrypoint: config.entrypoint,
      factory: config.factory,
    });
  }
  const matches: DetectedRuntime[] = [];
  for (const file of [
    "main.py",
    "app.py",
    "server.py",
    "app/main.py",
    "app/__init__.py",
    "src/main.py",
    "src/app.py",
    "src/app/main.py",
  ]) {
    const content = await readRuntimeFile(path.join(cwd, file));
    if (!content) continue;
    for (const [framework, constructor] of [
      ["fastapi", "FastAPI"],
      ["flask", "Flask"],
      ["starlette", "Starlette"],
    ] as const) {
      if (config && config.framework !== framework) continue;
      const instance = new RegExp(
        `^([A-Za-z_]\\w*)\\s*(?::[^=\\n]+)?=\\s*(?:\\w+\\.)?${constructor}\\s*\\(`,
        "m",
      ).exec(content);
      const factory =
        framework === "flask" &&
        /^def create_app\s*\(/m.test(content) &&
        /\bFlask\s*\(/.test(content);
      if (!instance && !factory) continue;
      const source = file
        .replace(/^src\//, "")
        .replace(/\/__init__\.py$|\.py$/g, "")
        .replace(/\//g, ".");
      matches.push(
        result(framework, {
          entrypoint: `${source}:${instance?.[1] || "create_app"}`,
          factory: !instance,
          appDirectory: file.startsWith("src/")
            ? path.join(cwd, "src")
            : undefined,
        }),
      );
    }
  }
  if (matches.length > 1)
    throw runtimePrecondition(
      "Multiple Python web entrypoints found. Set framework and entrypoint (for example main:app) in .chareh/runtime.json.",
    );
  if (matches.length === 1) return matches[0];
  if (
    config ||
    (await readRuntimeFile(path.join(cwd, "pyproject.toml"))) !== null ||
    (await readRuntimeFile(path.join(cwd, "requirements.txt"))) !== null
  ) {
    throw runtimePrecondition(
      "Python web entrypoint could not be detected. Set framework (django, fastapi, flask, starlette) and entrypoint in .chareh/runtime.json, or use a custom start command.",
    );
  }
  return result("node");
}
