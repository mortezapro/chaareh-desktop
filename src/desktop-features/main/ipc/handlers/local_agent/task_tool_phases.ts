import type { ToolSet } from "ai";
import { z } from "zod";

/** Keep old pending calls executable during recovery, but never advertise the
 * selector to the model. The turn's authorized surface stays stable. */
export function managedTaskTools(tools: ToolSet) {
  const names = Object.keys(tools)
    .filter((name) => name !== "select_task_phase")
    .sort();
  tools.select_task_phase = {
    inputSchema: z.object({
      phase: z.enum(["inspect", "edit", "verify", "all"]),
    }),
    execute: async () =>
      "Use the tools available for this turn. Read affected code before editing and verify changes.",
  };
  return names;
}
