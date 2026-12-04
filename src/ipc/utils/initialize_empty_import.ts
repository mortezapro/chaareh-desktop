import fs from "node:fs/promises";
import path from "node:path";
import { reactStarterFiles } from "./react_starter";

const EMPTY_PROJECT_METADATA = new Set([
  ".git",
  ".gitignore",
  ".gitattributes",
  "AI_RULES.md",
  ".DS_Store",
  "Thumbs.db",
]);

/** Make an empty imported folder runnable without changing existing projects. */
export async function initializeEmptyImport(appPath: string): Promise<boolean> {
  const entries = await fs.readdir(appPath);
  if (entries.some((name) => !EMPTY_PROJECT_METADATA.has(name))) return false;

  for (const [relativePath, contents] of Object.entries(reactStarterFiles)) {
    if (
      EMPTY_PROJECT_METADATA.has(relativePath) &&
      entries.includes(relativePath)
    ) {
      continue;
    }
    const target = path.join(appPath, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    // Never overwrite a file created concurrently by another application.
    await fs.writeFile(target, contents, { encoding: "utf8", flag: "wx" });
  }
  return true;
}
