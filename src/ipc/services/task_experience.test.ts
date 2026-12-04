// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const state = vi.hoisted(() => ({ directory: "", account: "first" }));
vi.mock("@/paths/paths", () => ({ getUserDataPath: () => state.directory }));
vi.mock("@/main/chareh_account_auth", () => ({
  accountManagedIdentity: async () => state.account,
}));
import {
  managedTaskKey,
  getManagedBinding,
  updateManagedBinding,
} from "./managed_task_store";
import {
  readProjectMemory,
  rememberProjectDecision,
  changeProjectMemory,
  projectMemoryPrompt,
} from "./project_memory";
import {
  activateTask,
  taskIsActive,
  awaitTaskApproval,
  taskApproval,
  resolveTaskApproval,
  requestTaskReestimate,
} from "./task_observations";
import {
  ExecutionProgressGuard,
  wrapTaskTools,
} from "@/desktop-features/main/ipc/handlers/local_agent/task_execution";
import { z } from "zod";
const conversationId = "11111111-1111-4111-8111-111111111111";
const runId = "22222222-2222-4222-8222-222222222222";
beforeEach(async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "task-experience-"));
  state.account = "first";
});
afterEach(async () => {
  await rm(state.directory, { recursive: true, force: true });
});
const options = (toolCallId: string) => ({ toolCallId, messages: [] });

describe("durable desktop recovery", () => {
  it("serializes concurrent tool results and separates accounts", async () => {
    const key = await managedTaskKey(1);
    await updateManagedBinding(key, () => ({ conversationId, runId }));
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        updateManagedBinding(key, (current) => ({
          ...current!,
          tools: {
            ...current!.tools,
            [index]: {
              fingerprint: String(index),
              state: "completed",
              result: String(index),
            },
          },
        })),
      ),
    );
    expect(Object.keys((await getManagedBinding(key))!.tools!)).toHaveLength(
      10,
    );
    state.account = "second";
    expect(await getManagedBinding(await managedTaskKey(1))).toBeUndefined();
  });
  it("fails closed on a corrupt journal", async () => {
    await writeFile(
      path.join(state.directory, "managed-conversations-v1.json"),
      "broken",
    );
    await expect(getManagedBinding(await managedTaskKey(1))).rejects.toThrow();
  });
  it("returns a confirmed mutation result after rebuilding tools without executing it twice", async () => {
    await updateManagedBinding(await managedTaskKey(1), () => ({
      conversationId,
      runId,
    }));
    const execute = vi.fn(async () => ({ type: "text", value: "written" }));
    const tools = {
      write_file: { inputSchema: z.object({ path: z.string() }), execute },
    };
    const first = wrapTaskTools(tools, 1, new ExecutionProgressGuard());
    await first.write_file.execute!({ path: "one" }, options("call-1"));
    const rebuilt = wrapTaskTools(tools, 1, new ExecutionProgressGuard());
    expect(
      await rebuilt.write_file.execute!({ path: "one" }, options("call-1")),
    ).toEqual({ type: "text", value: "written" });
    expect(execute).toHaveBeenCalledTimes(1);
    await expect(
      rebuilt.write_file.execute!({ path: "different" }, options("call-1")),
    ).rejects.toThrow("different arguments");
  });
  it("refuses uncertain mutations and permits safe reads after interruption", async () => {
    await updateManagedBinding(await managedTaskKey(1), () => ({
      conversationId,
      runId,
    }));
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error("power loss"))
      .mockResolvedValue("done");
    const tools = { write_file: { inputSchema: z.object({}), execute } };
    await expect(
      wrapTaskTools(tools, 1, new ExecutionProgressGuard()).write_file.execute!(
        {},
        options("uncertain"),
      ),
    ).rejects.toThrow("power loss");
    const guard = new ExecutionProgressGuard();
    await expect(
      wrapTaskTools(tools, 1, guard).write_file.execute!(
        {},
        options("uncertain"),
      ),
    ).rejects.toThrow("may already have taken effect");
    expect(guard.stalled).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error("disconnect"))
      .mockResolvedValue("contents");
    const reads = { read_file: { inputSchema: z.object({}), execute: read } };
    await expect(
      wrapTaskTools(reads, 1, new ExecutionProgressGuard()).read_file.execute!(
        {},
        options("read"),
      ),
    ).rejects.toThrow();
    await expect(
      wrapTaskTools(reads, 1, new ExecutionProgressGuard()).read_file.execute!(
        {},
        options("read"),
      ),
    ).resolves.toBe("contents");
  });
});
describe("project decisions", () => {
  it("preserves provenance and replaces superseded decisions without losing concurrent updates", async () => {
    const input = {
      category: "architecture" as const,
      decision: "Use PostgreSQL",
      rationale: "Explicit user request",
      expectedRevision: 0,
    };
    const first = await rememberProjectDecision(1, 2, 3, input);
    expect(first.decisions[0]).toMatchObject({
      sourceChatId: 2,
      sourceMessageId: 3,
    });
    await expect(rememberProjectDecision(1, 4, 5, input)).rejects.toThrow(
      "changed",
    );
    const second = await rememberProjectDecision(1, 4, 5, {
      ...input,
      expectedRevision: 1,
      replacesId: first.decisions[0].id,
      decision: "Use SQLite",
    });
    expect(second.decisions).toHaveLength(1);
    expect((await readProjectMemory(1)).decisions[0].decision).toBe(
      "Use SQLite",
    );
    expect((await readProjectMemory(2)).decisions).toEqual([]);
    expect(projectMemoryPrompt(second)).toContain(
      "current user's explicit request takes precedence",
    );
    await changeProjectMemory(1, (memory) => {
      memory.decisions = [];
    });
    expect((await readProjectMemory(1)).decisions).toEqual([]);
  });
});
describe("execution progress", () => {
  it("requests a different strategy at three repeats and stops at five", () => {
    const guard = new ExecutionProgressGuard();
    for (let index = 0; index < 2; index++)
      expect(guard.observe("run_tests", {}, "same error")).toBeNull();
    expect(guard.observe("run_tests", {}, "same error")).toContain(
      "different strategy",
    );
    guard.observe("run_tests", {}, "same error");
    expect(guard.stalled).toBe(false);
    guard.observe("run_tests", {}, "same error");
    expect(guard.stalled).toBe(true);
  });
  it("recognizes alternating loops and clears repeats after real mutations", () => {
    const guard = new ExecutionProgressGuard();
    for (let index = 0; index < 4; index++) {
      guard.observe("grep", { query: "a" }, "no results");
      guard.observe("read_file", { path: "a" }, "same content");
    }
    guard.progress();
    expect(guard.observe("grep", { query: "a" }, "no results")).toBeNull();
    expect(guard.stalled).toBe(false);
  });
  it("retains root activity across a nested provider call", () => {
    const endRoot = activateTask("activity");
    const endProvider = activateTask("activity");
    endProvider();
    endProvider();
    expect(taskIsActive("activity")).toBe(true);
    endRoot();
    expect(taskIsActive("activity")).toBe(false);
  });
});
describe("inline estimate approval", () => {
  it("rejects an expired decision even before the timeout callback runs", async () => {
    const key = await managedTaskKey(11);
    const promise = awaitTaskApproval(key, { unit: "credits" } as never);
    await vi.waitFor(() => expect(taskApproval(key)).not.toBeNull());
    const current = taskApproval(key)!;
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse(current.expiresAt) + 1);
    try {
      expect(() => resolveTaskApproval(key, current.id, true)).toThrow(
        "no longer",
      );
      await expect(promise).rejects.toThrow("cancelled");
    } finally {
      clock.mockRestore();
    }
    expect(taskApproval(key)).toBeNull();
  });
  it.each(["0", "25500000"])(
    "revises a quote to cap %s without approving and rejects stale clicks",
    async (cap) => {
      const key = await managedTaskKey(10);
      const promise = awaitTaskApproval(key, { unit: "credits" } as never);
      await vi.waitFor(() => expect(taskApproval(key)).not.toBeNull());
      const current = taskApproval(key)!;
      expect(current.expiresAt).toBeTruthy();
      expect(() => requestTaskReestimate(key, current.id, "-1")).toThrow();
      requestTaskReestimate(key, current.id, cap);
      expect(() => resolveTaskApproval(key, current.id, true)).toThrow(
        "no longer",
      );
      await expect(promise).resolves.toEqual({ cap });
      expect(taskApproval(key)).toBeNull();
    },
  );
  it("rejects stale approvals and unblocks a matching approval", async () => {
    const key = await managedTaskKey(9);
    const promise = awaitTaskApproval(key, {} as never);
    await vi.waitFor(() => expect(taskApproval(key)).not.toBeNull());
    const approval = taskApproval(key)!;
    expect(() => resolveTaskApproval(key, "stale", true)).toThrow("no longer");
    resolveTaskApproval(key, approval.id, true);
    await promise;
    expect(taskApproval(key)).toBeNull();
  });
  it("cancels parked approval and removes the card on abort", async () => {
    const controller = new AbortController();
    const key = await managedTaskKey(9);
    const promise = awaitTaskApproval(key, {} as never, controller.signal);
    controller.abort();
    await expect(promise).rejects.toThrow("cancelled");
    expect(taskApproval(key)).toBeNull();
  });
});
