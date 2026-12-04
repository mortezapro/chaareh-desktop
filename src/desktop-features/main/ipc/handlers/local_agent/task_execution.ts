import { createHash } from "node:crypto";
import type { ToolSet } from "ai";
import {
  getManagedBinding,
  managedTaskKey,
  updateManagedBinding,
} from "@/ipc/services/managed_task_store";
import { observeTask, taskObservation } from "@/ipc/services/task_observations";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { withLock } from "@/ipc/utils/lock_utils";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export class ExecutionProgressGuard {
  private observations: string[] = [];
  stalled = false;
  pauseReason: "strategy_change" | "uncertain_tool" = "strategy_change";
  progress() {
    this.observations = [];
  }
  observe(name: string, args: unknown, result: unknown) {
    const signature = digest({ name, args, result });
    this.observations.push(signature);
    this.observations = this.observations.slice(-12);
    const repeats = this.observations.filter(
      (entry) => entry === signature,
    ).length;
    if (repeats >= 5) this.stalled = true;
    return repeats >= 3
      ? "Execution has repeated the same operation with the same result. Stop repeating this approach. Inspect new evidence, identify the failed assumption, and use a different strategy. If blocked, report the blocker and preserved changes."
      : null;
  }
}

// Unknown plugin/sandbox tools are conservatively treated as mutations. A
// crash after side effects but before result persistence is never auto-replayed.
const REPLAYABLE_READS = new Set([
  "read_file",
  "read_files",
  "read_tool_output",
  "list_files",
  "grep",
  "read_guide",
  "search_chats",
  "read_chat",
  "read_project_memory",
  "get_database_table_schema",
]);
export function wrapTaskTools(
  tools: ToolSet,
  chatId: number,
  guard: ExecutionProgressGuard,
  mutationCount: () => number = () => 0,
): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, definition]) => {
      if (!definition.execute) return [name, definition];
      const execute = definition.execute;
      return [
        name,
        {
          ...definition,
          execute: async (
            args: unknown,
            options: Parameters<NonNullable<typeof definition.execute>>[1],
          ) => {
            const key = await managedTaskKey(chatId);
            return withLock(
              `managed-tool:${key}:${options.toolCallId}`,
              async () => {
                if (key !== (await managedTaskKey(chatId)))
                  throw new charehError(
                    "The signed-in account changed.",
                    charehErrorKind.Auth,
                  );
                const binding = await getManagedBinding(key);
                const callId = options.toolCallId;
                const fingerprint = digest({ name, args });
                const previous = binding?.tools?.[callId];
                if (previous) {
                  if (previous.fingerprint !== fingerprint)
                    throw new charehError(
                      "A recovered tool call has different arguments. Execution stopped to protect your project.",
                      charehErrorKind.Conflict,
                    );
                  if (previous.state === "completed") return previous.result;
                  if (!REPLAYABLE_READS.has(name)) {
                    guard.stalled = true;
                    guard.pauseReason = "uncertain_tool";
                    observeTask(key, "interrupted", {
                      tool: name,
                      error: "uncertain_tool",
                    });
                    throw new charehError(
                      `The interrupted ${name} operation may already have taken effect. Inspect the project before attempting it again.`,
                      charehErrorKind.Precondition,
                    );
                  }
                }
                if (guard.stalled)
                  throw new charehError(
                    "Execution paused after repeated operations without progress.",
                    charehErrorKind.Precondition,
                  );
                if (binding?.runId)
                  await updateManagedBinding(key, (current) => ({
                    ...current!,
                    tools: {
                      ...current!.tools,
                      [callId]: { fingerprint, state: "started" },
                    },
                  }));
                const phase =
                  /^(run_tests|run_type_checks|run_build|run_pre_commit)$/.test(
                    name,
                  )
                    ? "checking"
                    : /^(write|search_replace|copy|delete|rename|add_|execute|git_restore)/.test(
                          name,
                        )
                      ? "editing"
                      : "reading";
                observeTask(key, phase, { tool: name });
                let result: unknown;
                const beforeMutation = mutationCount();
                try {
                  result = await execute(args, options);
                } catch (error) {
                  const advice = guard.observe(name, args, {
                    error:
                      error instanceof Error ? error.message : String(error),
                  });
                  if (advice)
                    observeTask(key, guard.stalled ? "stalled" : "reading", {
                      tool: name,
                      error: "strategy_change",
                    });
                  // A failed invocation may have partially mutated state. Retain its
                  // started journal record until inspected; do not cache it as success.
                  if (advice && error instanceof Error)
                    error.message += `\n${advice}`;
                  throw error;
                }
                if (mutationCount() !== beforeMutation) guard.progress();
                const advice = guard.observe(name, args, result);
                if (advice) {
                  if (typeof result === "string") result += `\n\n${advice}`;
                  else if (
                    result &&
                    typeof result === "object" &&
                    "type" in result &&
                    result.type === "text" &&
                    "value" in result
                  )
                    result = {
                      ...result,
                      value: `${result.value}\n\n${advice}`,
                    };
                }
                if (binding?.runId)
                  await updateManagedBinding(key, (current) => ({
                    ...current!,
                    tools: {
                      ...current!.tools,
                      [callId]: { fingerprint, state: "completed", result },
                    },
                  }));
                observeTask(key, guard.stalled ? "stalled" : phase, {
                  tool: name,
                  completedTools:
                    (taskObservation(key)?.completedTools ?? 0) + 1,
                  ...(advice ? { error: "strategy_change" } : {}),
                });
                return result;
              },
            );
          },
        },
      ];
    }),
  );
}
