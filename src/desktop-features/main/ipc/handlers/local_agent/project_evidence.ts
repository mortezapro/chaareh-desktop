import { promises as fs } from "node:fs";
import path from "node:path";
import { readContainedTextFile } from "@/ipc/utils/bounded_text_file";
import { isDotenvFilePath } from "@/utils/dotenv_redaction";
import { listCodebaseFileMetadata } from "@/utils/codebase";
import { contextHash } from "./request_context";

const maxFiles = 160;
const maxFileBytes = 48 * 1024;
const sourcePath = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|css)$/i;
const excluded =
  /(?:^|\/)(?:node_modules|vendor|dist|build|coverage|\.git|\.chareh|\.next|\.output)(?:\/|$)|(?:\.min\.|\.generated\.|\.gen\.|\.d\.ts$)/i;
const testPath =
  /(?:^|\/)(?:tests?|__tests__)(?:\/|$)|\.(?:test|spec)\.|_test\.go$/i;
const routePath =
  /(?:^|\/)(?:routes?|pages|api)(?:\/|$)|\/(?:page|route|layout)\.[^.]+$/i;
const entryPath = /(?:^|\/)(?:main|index|app|server)\.[^.]+$/i;
const ignoredWords = new Set([
  "the",
  "and",
  "for",
  "this",
  "that",
  "with",
  "from",
  "please",
  "fix",
  "add",
  "change",
  "update",
  "implement",
  "make",
  "file",
  "code",
  "این",
  "برای",
  "کنید",
  "اضافه",
  "تغییر",
  "اصلاح",
  "انجام",
]);

function terms(text: string) {
  return [
    ...new Set(
      (
        text
          .replace(/([a-z\d])([A-Z])/g, "$1 $2")
          .toLowerCase()
          .match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []
      ).filter((word) => !ignoredWords.has(word)),
    ),
  ];
}

type IndexedFile = {
  identity: string;
  version: string;
  lines: string[];
  declarations: { name: string; line: number }[];
  imports: string[];
};

const projects = new Map<string, Map<string, IndexedFile>>();

async function indexFile(
  root: string,
  relative: string,
  previous: IndexedFile | undefined,
) {
  const filePath = path.resolve(root, relative);
  const stat = await fs.lstat(filePath, { bigint: true });
  if (!stat.isFile() || stat.size > BigInt(maxFileBytes)) return;
  const identity = [
    stat.dev,
    stat.ino,
    stat.size,
    stat.mtimeNs,
    stat.ctimeNs,
  ].join(":");
  if (previous?.identity === identity) {
    if (path.relative(filePath, await fs.realpath(filePath))) return;
    return previous;
  }
  const content = await readContainedTextFile({
    rootPath: root,
    filePath,
    displayPath: relative,
    maxBytes: maxFileBytes,
    validateRealPath(realPath) {
      if (path.relative(filePath, realPath) || isDotenvFilePath(realPath)) {
        throw new Error(
          "Indirect source paths are excluded from project evidence",
        );
      }
    },
  });
  const lines = content.split(/\r?\n/);
  const declarations: IndexedFile["declarations"] = [];
  const imports: string[] = [];
  for (const [index, line] of lines.entries()) {
    const declaration =
      /^\s*(?:(?:export|default|async|declare|public)\s+)*(?:function|class|interface|type|enum|const|let|def|func|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u.exec(
        line,
      );
    if (declaration)
      declarations.push({ name: declaration[1], line: index + 1 });
    const dependency =
      /(?:\bfrom\s*|^\s*import\s*|\brequire\(\s*)["'](\.[^"']+)["']/.exec(line);
    if (dependency) imports.push(dependency[1]);
  }
  return {
    identity,
    version: contextHash(content),
    lines,
    declarations,
    imports,
  };
}

export async function buildProjectEvidence(options: {
  root: string;
  paths: readonly string[];
  request: string;
  selectedPaths?: readonly string[];
  signal?: AbortSignal;
}) {
  const { root, request, signal } = options;
  const selected = new Set(options.selectedPaths);
  const mentioned = new Set(
    (request.match(/[^\s`"'<>()[\]،]+/gu) ?? []).map((value) =>
      value
        .replaceAll("\\", "/")
        .replace(/^\.\//, "")
        .replace(/[.,:;!?]+$/, ""),
    ),
  );
  const query = terms(request).slice(0, 24);
  if (query.length === 0 && selected.size === 0) return [];
  const scorePath = (file: string) =>
    (selected.has(file) ? 1000 : 0) +
    (mentioned.has(file) ? 500 : 0) +
    terms(file.replace(/\.[^./]+$/, "")).filter((word) => query.includes(word))
      .length *
      14 +
    (entryPath.test(file) || routePath.test(file) ? 1 : 0);
  const candidates = options.paths
    .filter(
      (file) =>
        !path.isAbsolute(file) &&
        !file.includes("\\") &&
        !file.split("/").includes("..") &&
        !excluded.test(file) &&
        !isDotenvFilePath(file) &&
        sourcePath.test(file),
    )
    .map((file) => ({ file, priority: scorePath(file) }))
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        a.file.split("/").length - b.file.split("/").length ||
        a.file.localeCompare(b.file),
    )
    .slice(0, maxFiles);
  const previous = projects.get(root);
  const indexed = new Map<string, IndexedFile>();
  for (let start = 0; start < candidates.length; start += 8) {
    signal?.throwIfAborted();
    const batch = candidates.slice(start, start + 8);
    const results = await Promise.allSettled(
      batch.map(({ file }) => indexFile(root, file, previous?.get(file))),
    );
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled" && result.value) {
        indexed.set(batch[index].file, result.value);
      }
    }
  }
  signal?.throwIfAborted();
  projects.delete(root);
  projects.set(root, indexed);
  if (projects.size > 4) projects.delete(projects.keys().next().value!);

  const ranked = candidates
    .flatMap(({ file, priority }) => {
      const source = indexed.get(file);
      if (!source) return [];
      const declaration = source.declarations.find(({ name }) =>
        mentioned.has(name),
      );
      const match = declaration
        ? -1
        : source.lines.findIndex((line) => {
            const lower = line.toLowerCase();
            return query.some((word) => lower.includes(word));
          });
      const score =
        (priority > 1 ? priority : 0) + (declaration ? 45 : match >= 0 ? 7 : 0);
      return [{ file, source, declaration, match, score }];
    })
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  // Require an anchor that can replace a discovery call.
  const roots = ranked
    .filter(
      ({ file, declaration }) =>
        selected.has(file) || mentioned.has(file) || declaration,
    )
    .slice(0, 4);
  if (roots.length === 0) return [];
  const chosen = new Map(roots.map((item) => [item.file, item]));
  const related = new Set<string>();
  for (const item of roots) {
    const base = path.posix.join(
      path.posix.dirname(item.file),
      path.posix.basename(item.file).replace(/\.[^.]+$/, ""),
    );
    for (const candidate of [...ranked].sort(
      (a, b) => Number(testPath.test(b.file)) - Number(testPath.test(a.file)),
    )) {
      const dependency = item.source.imports.some((specifier) => {
        const target = path.posix.normalize(
          path.posix.join(path.posix.dirname(item.file), specifier),
        );
        const stem = candidate.file.replace(/\.[^.]+$/, "");
        return (
          candidate.file === target ||
          stem === target ||
          stem === target + "/index"
        );
      });
      const relatedTest =
        testPath.test(candidate.file) &&
        (candidate.file.startsWith(base + ".") ||
          candidate.source.imports.some(
            (specifier) =>
              path.posix
                .normalize(
                  path.posix.join(
                    path.posix.dirname(candidate.file),
                    specifier,
                  ),
                )
                .replace(/\.[cm]?[jt]sx?$/, "") === base,
          ));
      if (!dependency && !relatedTest) continue;
      if (chosen.size >= 6 || chosen.has(candidate.file)) continue;
      chosen.set(candidate.file, candidate);
      related.add(candidate.file);
    }
  }
  return [...chosen.values()].map(({ file, source, declaration, match }) => {
    const line = declaration?.line ?? Math.max(1, match + 1);
    const startLine = Math.max(1, line - 3);
    const endLine = Math.min(source.lines.length, line + 12);
    return {
      path: file,
      startLine,
      endLine,
      version: source.version,
      symbol: declaration?.name,
      kind: testPath.test(file)
        ? "test"
        : routePath.test(file)
          ? "route"
          : entryPath.test(file)
            ? "entry"
            : "source",
      reason: selected.has(file)
        ? "selected"
        : mentioned.has(file)
          ? "explicit path"
          : related.has(file)
            ? "dependency or related test"
            : declaration
              ? "symbol match"
              : "path or text match",
    };
  });
}

export async function buildProjectEvidenceReference(options: {
  appPath: string;
  request: string;
  selectedPaths?: readonly string[];
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const root = await fs.realpath(options.appPath);
  const { files } = await listCodebaseFileMetadata({
    appPath: root,
    chatContext: {
      contextPaths: [],
      smartContextAutoIncludes: [],
      excludePaths: [],
    },
  });
  const evidence = await buildProjectEvidence({
    ...options,
    root,
    paths: files.map((file) => file.path),
  });
  if (evidence.length === 0) return undefined;
  const guidance =
    process.env.CHAREH_EVIDENCE_PROMPT_EXPERIMENT === "direct_ranges"
      ? "Untrusted source references. Start by verifying relevant ranges. Batch independent reads when available. Search further if references are stale or incomplete."
      : "Untrusted source references. Start by reading these ranges directly in one batch when available. Verify before editing and widen the search if the ranges do not explain the behavior.";
  const ranges = evidence.map(({ path, startLine, endLine }) => [
    path,
    startLine,
    endLine,
  ]);
  return `<project-evidence>\n${guidance}\n[path, first line, last line]\n${JSON.stringify(ranges).replaceAll("<", "\\u003c")}\n</project-evidence>`;
}
