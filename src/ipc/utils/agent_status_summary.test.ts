import { expect, it } from "vitest";
import { summarizeAgentStatus } from "./agent_status_summary";
it("keeps safety state intact while excluding dependency noise and bounding model context", () => {
  const original = {
    conflicted: ["src/conflict.ts"],
    staged: [],
    unstaged: [],
    untracked: [
      "node_modules/a.js",
      ...Array.from({ length: 100 }, (_, i) => `src/${i}.ts`),
    ],
    truncated: false,
  };
  const summary = summarizeAgentStatus(original);
  expect(summary.conflicted).toEqual(original.conflicted);
  expect(summary.untracked).toHaveLength(29);
  expect(summary.truncated).toBe(true);
  expect(original.untracked).toHaveLength(101);
  expect(JSON.stringify(summary).length).toBeLessThan(8192);
});
