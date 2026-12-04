import { expect, it } from "vitest";
import { z } from "zod";
import type { ToolSet } from "ai";
import { managedTaskTools } from "./task_tool_phases";

it("exposes inspection, editing and checks together without granting additional tools", async () => {
  const definition = { inputSchema: z.object({}), execute: async () => "" };
  const tools: ToolSet = {
    read_file: definition,
    write_file: definition,
    run_tests: definition,
    custom_mcp: definition,
  };

  const names = managedTaskTools(tools);
  expect(names).toEqual(["custom_mcp", "read_file", "run_tests", "write_file"]);
  expect(tools.write_file).toBe(definition);
  await tools.select_task_phase.execute!({ phase: "inspect" }, {} as never);
  expect(names).toEqual(["custom_mcp", "read_file", "run_tests", "write_file"]);
});

it("keeps a read-only surface restricted even when recovering an old edit phase call", async () => {
  const tools: ToolSet = { read_file: { inputSchema: z.object({}) } };
  expect(managedTaskTools(tools)).toEqual(["read_file"]);
  await tools.select_task_phase.execute!({ phase: "edit" }, {} as never);
  expect(tools.write_file).toBeUndefined();
});
