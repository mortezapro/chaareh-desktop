import { expect, it } from "vitest";
import {
  readGuideTool,
  specializedGuideCatalog,
  specializedGuideContent,
} from "./read_guide";
import type { AgentContext } from "./types";

it("loads an optional guide only for its active capability and keeps authentication framework filtering", async () => {
  const tools = new Set(["read_guide", "search_replace", "write_file"]);
  const ctx = {
    frameworkType: "nextjs",
    resolveSpecializedGuide: (id: string) => specializedGuideContent(id, tools),
  } as AgentContext;
  expect(specializedGuideCatalog(tools).map(({ id }) => id)).toEqual([
    "file-editing",
  ]);
  await expect(
    readGuideTool.execute({ guide: "file-editing" }, ctx),
  ).resolves.toContain("search_replace");
  tools.delete("write_file");
  await expect(
    readGuideTool.execute({ guide: "file-editing" }, ctx),
  ).rejects.toThrow("not found");
  const auth = await readGuideTool.execute(
    { guide: "add-authentication" },
    ctx,
  );
  expect(auth).not.toContain("\n<vite-nitro-only>\n");
  await expect(
    readGuideTool.execute({ guide: "constructor" }, ctx),
  ).rejects.toThrow("not found");
});
