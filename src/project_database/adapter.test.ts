import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ workers: [] as any[] }));
vi.mock("node:worker_threads", async () => {
  const { EventEmitter } = await import("node:events");
  class MockWorker extends EventEmitter {
    terminate = vi.fn(async () => 0);
    constructor(..._args: unknown[]) {
      super();
      state.workers.push(this);
    }
  }
  return { Worker: MockWorker, default: { Worker: MockWorker } };
});
import { boundDatabaseResult, sqliteRequest } from "./adapter";

afterEach(() => {
  vi.useRealTimers();
  state.workers.length = 0;
});
describe("SQLite worker lifecycle", () => {
  it("returns one result and terminates the worker", async () => {
    const promise = sqliteRequest({
      filename: "project.sqlite",
      query: "SELECT 1",
    });
    const worker = state.workers[0];
    worker.emit("message", {
      result: { rows: [{ value: 1 }], affectedRows: 0, truncated: false },
    });
    worker.emit("exit", 1);
    expect((await promise).rows).toEqual([{ value: 1 }]);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("rejects a clean exit before a reply", async () => {
    const promise = sqliteRequest({ filename: "project.sqlite" });
    const assertion = expect(promise).rejects.toThrow("before returning");
    state.workers[0].emit("exit", 0);
    await assertion;
  });
  it("kills timed out queries", async () => {
    vi.useFakeTimers();
    const promise = sqliteRequest({ filename: "project.sqlite" });
    const assertion = expect(promise).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(state.workers[0].terminate).toHaveBeenCalledOnce();
  });
  it("surfaces worker errors", async () => {
    const promise = sqliteRequest({ filename: "project.sqlite" });
    const assertion = expect(promise).rejects.toThrow("memory limit");
    state.workers[0].emit("error", new Error("memory limit"));
    await assertion;
  });
});
describe("bounded database output", () => {
  it("bounds rows and serializes big integers", () => {
    const result = boundDatabaseResult(
      Array.from({ length: 700 }, () => ({ id: 10n })),
    );
    expect(result.rows).toHaveLength(500);
    expect(result.rows[0]).toEqual({ id: "10" });
    expect(result.truncated).toBe(true);
  });
  it("bounds bytes", () => {
    const result = boundDatabaseResult([{ value: "x".repeat(600_000) }]);
    expect(result.rows).toEqual([]);
    expect(result.truncated).toBe(true);
  });
});
