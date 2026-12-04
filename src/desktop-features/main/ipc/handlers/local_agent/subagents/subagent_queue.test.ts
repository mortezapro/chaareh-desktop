import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityHandle } from "./mutation_activity_tracker";
import { enqueueRun } from "./subagent_queue";
import {
  activeRunsByChat,
  followupCleanupTimers,
  followupRunners,
  pendingRuns,
} from "./subagent_runtime";
import { finishThread } from "./subagent_store";
import { subagentDisposalRegistry } from "./subagent_disposal_registry";

vi.mock("./subagent_store", () => ({
  finishThread: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/db", () => ({ db: {} }));

describe("sub-agent run queue", () => {
  const completions: Array<() => void> = [];
  const makeRun = (
    threadId: string,
    chatId = 1,
    source: "model" | "auto_review" | "review_button" = "model",
  ) => ({
    threadId,
    chatId,
    source,
    run: vi.fn(() => new Promise<void>((resolve) => completions.push(resolve))),
    activity: { settle: vi.fn() } as unknown as ActivityHandle,
  });

  beforeEach(() => vi.mocked(finishThread).mockClear());
  afterEach(async () => {
    pendingRuns.splice(0);
    completions.splice(0).forEach((resolve) => resolve());
    await vi.waitFor(() =>
      expect(
        [...activeRunsByChat.values()].every((runs) => runs.size === 0),
      ).toBe(true),
    );
    activeRunsByChat.clear();
    for (const timer of followupCleanupTimers.values()) clearTimeout(timer);
    followupCleanupTimers.clear();
    followupRunners.clear();
    vi.restoreAllMocks();
  });

  it("limits each chat to three runs and admits another chat independently", async () => {
    const runs = [
      makeRun("a"),
      makeRun("b"),
      makeRun("c"),
      makeRun("d"),
      makeRun("other", 2),
    ];
    runs.forEach(enqueueRun);
    expect(runs.map((item) => item.run.mock.calls.length)).toEqual([
      1, 1, 1, 0, 1,
    ]);
    completions.shift()!();
    await vi.waitFor(() => expect(runs[3].run).toHaveBeenCalledOnce());
    expect(runs[0].activity.settle).toHaveBeenCalledOnce();
    expect(activeRunsByChat.get(1)?.size).toBe(3);
  });

  it("replaces queued automatic reviews and runs an explicit review first", async () => {
    [makeRun("a"), makeRun("b"), makeRun("c")].forEach(enqueueRun);
    const oldReview = makeRun("old-review", 1, "auto_review");
    const nextReview = makeRun("new-review", 1, "auto_review");
    const explicit = makeRun("explicit", 1, "review_button");
    enqueueRun(oldReview);
    enqueueRun(nextReview);
    enqueueRun(explicit);
    expect(oldReview.activity.settle).toHaveBeenCalledOnce();
    expect(finishThread).toHaveBeenCalledWith(
      "old-review",
      "cancelled",
      null,
      "Superseded by a newer auto-review target.",
    );
    completions.shift()!();
    await vi.waitFor(() => expect(explicit.run).toHaveBeenCalledOnce());
    expect(nextReview.run).not.toHaveBeenCalled();
  });

  it("settles rejected work without starting it after chat admission closes", () => {
    const disposal = subagentDisposalRegistry.beginDisposal(1);
    try {
      const item = makeRun("deleted");
      followupRunners.set(item.threadId, vi.fn());
      enqueueRun(item);
      expect(item.run).not.toHaveBeenCalled();
      expect(item.activity.settle).toHaveBeenCalledOnce();
      expect(followupRunners.has(item.threadId)).toBe(false);
      expect(finishThread).toHaveBeenCalledWith(
        "deleted",
        "cancelled",
        null,
        "The owning chat is being deleted.",
      );
    } finally {
      disposal.release();
    }
  });
});
