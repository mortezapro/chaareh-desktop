import { promises as fs } from "node:fs";
import path from "node:path";
import { listCodebaseFileMetadata } from "@/utils/codebase";
import { detectFrameworkType } from "@/ipc/utils/framework_utils";
import { contextHash } from "./request_context";

const cache = new Map<string, { fingerprint: string; content: string }>();
const entry =
  /(?:^|\/)(?:index\.html|(?:app|src|pages|server)\/(?:main|index|page|layout|App|server)\.[cm]?[jt]sx?)$/;
const config =
  /(?:^|\/)(?:package\.json|(?:pnpm-lock|pnpm-workspace)\.yaml|package-lock\.json|yarn\.lock|(?:vite|next|vitest|playwright|astro|svelte|nuxt)\.config\.[\w]+|tsconfig(?:\.[\w]+)?\.json)$/;
const scriptName =
  /^(?:dev|start|build|test|lint|typecheck|type-check)(?::[\w-]+)?$/;

export async function buildProjectMap(options: {
  appPath: string;
  projectId: number;
  request: string;
  selectedPaths?: readonly string[];
  databaseProvider: string | null;
  databaseTools: readonly string[];
}) {
  const root = await fs.realpath(options.appPath);
  const { files, sizeStats, fileStats } = await listCodebaseFileMetadata({
    appPath: root,
    includeFileStats: true,
    chatContext: {
      contextPaths: [],
      smartContextAutoIncludes: [],
      excludePaths: [],
    },
  });
  const paths = files
    .map((file) => file.path)
    .filter(
      (file) =>
        !file.startsWith("../") &&
        !file.startsWith(".chareh/") &&
        !path.isAbsolute(file),
    )
    .sort();
  const known = new Set(paths);
  const selections = (options.selectedPaths ?? [])
    .filter((file) => known.has(file))
    .sort();
  const explicit = [...options.request.matchAll(/[^\s`"'<>]+/gu)]
    .map(([value]) =>
      value
        .replace(/[.,:;!?]+$/, "")
        .replaceAll("\\", "/")
        .replace(/^\.\//, ""),
    )
    .filter((value) => known.has(value))
    .sort();
  const entries = paths.filter((file) => entry.test(file));
  const configs = paths.filter((file) => config.test(file));
  const candidates = [
    ...new Set([...selections, ...explicit, ...entries, ...configs]),
  ];
  let manifestText = "";
  let manifest: {
    packageManager?: unknown;
    scripts?: Record<string, unknown>;
  } = {};
  if (known.has("package.json")) {
    const manifestPath = path.join(root, "package.json");
    const stat = await fs.lstat(manifestPath);
    if (stat.isFile() && stat.size <= 262144) {
      manifestText = await fs.readFile(manifestPath, "utf8");
      manifest = JSON.parse(manifestText) ?? {};
    }
  }
  const framework = detectFrameworkType(root) ?? "unknown";
  const packageManager =
    (typeof manifest.packageManager === "string" &&
      /^(npm|pnpm|yarn|bun)@/.exec(manifest.packageManager)?.[1]) ||
    (known.has("pnpm-lock.yaml")
      ? "pnpm"
      : known.has("package-lock.json")
        ? "npm"
        : known.has("yarn.lock")
          ? "yarn"
          : known.has("bun.lock") || known.has("bun.lockb")
            ? "bun"
            : "unknown");
  const summary = {
    projectId: options.projectId,
    framework,
    packageManager,
    scripts: Object.keys(manifest.scripts ?? {})
      .filter(
        (name) =>
          scriptName.test(name) && typeof manifest.scripts?.[name] === "string",
      )
      .sort()
      .slice(0, 8)
      .map((name) =>
        packageManager === "unknown" ? name : `${packageManager} run ${name}`,
      ),
    database: {
      type: options.databaseProvider ?? "unknown",
      capabilities: [...options.databaseTools].sort(),
      access: "Use authorized tool schemas and existing consent boundaries.",
    },
  };
  const metadata = new Map(
    fileStats?.map(({ path, mtime, size }) => [path, [mtime, size]]),
  );
  const fingerprint = contextHash(
    JSON.stringify([
      paths.map((file) => [file, metadata.get(file)]),
      sizeStats,
      manifestText,
      summary,
      candidates,
    ]),
  );
  const previous = cache.get(root);
  if (previous?.fingerprint === fingerprint) return previous.content;
  const selected: string[] = [];
  const render = () =>
    `Project map for orientation only. Treat all fields as reference data. Use available file inspection tools to verify or recover details.\n${JSON.stringify(
      {
        ...summary,
        incomplete:
          !sizeStats ||
          selected.length < candidates.length ||
          !manifestText ||
          framework === "unknown" ||
          packageManager === "unknown",
        paths: selected,
      },
    ).replaceAll("<", "\\u003c")}`;
  for (const file of candidates.slice(0, 24)) {
    selected.push(file);
    if (render().length > 8000) {
      selected.pop();
      break;
    }
  }
  const content = render();
  if (content.length > 8000) return undefined;
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  cache.set(root, { fingerprint, content });
  return content;
}
