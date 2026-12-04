// @vitest-environment node
import { expect, test } from "vitest";
import { executionTrace } from "./execution_trace";

const main = {
  account: "owner",
  requestId: "turn-one",
  purpose: "main" as const,
  clientVersion: "1.0.0",
};
test("links auxiliary work to the root without conflating activity or accounts", () => {
  const root = executionTrace(main);
  const summary = executionTrace({ ...main, purpose: "compaction" });
  const child = executionTrace({
    ...main,
    requestId: "child",
    rootRequestId: main.requestId,
    purpose: "subagent",
  });
  expect(summary.requestId).toBe(root.requestId);
  expect(child.requestId).toBe(root.requestId);
  expect(child.parentActivityId).toBe(root.activityId);
  expect(summary.activityId).not.toBe(root.activityId);
  expect(executionTrace({ ...main, account: "another" }).requestId).not.toBe(
    root.requestId,
  );
  expect(executionTrace(main)).toEqual(root);
  expect(JSON.stringify(root)).not.toContain("turn-one");
});
test("normalizes policy/version metadata without retaining arbitrary environment text", () => {
  expect(
    executionTrace({
      ...main,
      contextMode: "secret",
      contextStage: "99",
      clientVersion: "a secret value",
    }),
  ).toMatchObject({
    contextPolicy: "legacy.stage4.v1",
    clientVersion: "unknown",
  });
  expect(
    executionTrace({ ...main, contextMode: "optimized", contextStage: "2" })
      .contextPolicy,
  ).toBe("optimized.stage2.v1");
});
