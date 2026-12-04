import { afterEach, expect, it, vi } from "vitest";
import { AGENT_READ_FILE_TRUNCATION_NOTICE } from "@/ipc/utils/bounded_text_file";
import { readFileTool } from "./read_file";
import { readFilesTool } from "./read_files";
import type { AgentContext } from "./types";

const ctx = { onXmlComplete: vi.fn() } as unknown as AgentContext;
const range = (start: number, end: number) => ({
  path: "src/فارسی.ts",
  start_line_one_indexed: start,
  end_line_one_indexed_inclusive: end,
});

afterEach(() => vi.restoreAllMocks());

it("reads a transitive overlap once and keeps open-ended, disjoint and cross-app reads separate", async () => {
  const read = vi.spyOn(readFileTool, "execute").mockResolvedValue("contents");
  const otherApp = { ...range(2, 5), app_name: "other" };
  const paged = { path: range(1, 1).path };
  const result = await readFilesTool.execute(
    {
      files: [
        range(8, 12),
        otherApp,
        range(2, 5),
        range(5, 8),
        paged,
        range(13, 15),
      ],
    },
    ctx,
  );
  expect(read.mock.calls.map(([args]) => args)).toEqual([
    range(2, 12),
    otherApp,
    paged,
    range(13, 15),
  ]);
  expect(result).toContain("File 1, 3, 4");
  expect(result.match(/contents/g)).toHaveLength(4);
});

it("falls back to each original read if the combined range exceeds the output limit", async () => {
  const read = vi
    .spyOn(readFileTool, "execute")
    .mockResolvedValueOnce("partial" + AGENT_READ_FILE_TRUNCATION_NOTICE)
    .mockResolvedValueOnce("first excerpt")
    .mockResolvedValueOnce("second excerpt");
  const result = await readFilesTool.execute(
    { files: [range(1, 3), range(3, 8)] },
    ctx,
  );
  expect(read.mock.calls.map(([args]) => args)).toEqual([
    range(1, 8),
    range(1, 3),
    range(3, 8),
  ]);
  expect(result).toContain("first excerpt");
  expect(result).toContain("second excerpt");
  expect(result).not.toContain("partial");
});
