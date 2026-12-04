import { expect, it } from "vitest";
import {
  consolidateRequestBlocks,
  managedContextPolicy,
  requestBlock,
} from "./request_context";

it("deduplicates exact app context and supersedes only older snapshots from the same source", () => {
  const create = (
    content: string,
    version: number,
    source = "memory",
    scope = "one",
  ) =>
    requestBlock({
      id: "snapshot",
      kind: "memory",
      version,
      source,
      scope,
      authority: "reference",
      content,
    });
  const old = create("old", 1);
  const current = create("جدید", 2);
  const conflicting = create(" جدید", 2);
  const otherSource = create("جدید", 2, "other");
  const otherProject = create("جدید", 2, "memory", "two");
  const result = consolidateRequestBlocks([
    old,
    current,
    current,
    conflicting,
    otherSource,
    otherProject,
  ]);
  expect(result.blocks).toEqual([
    current,
    conflicting,
    otherSource,
    otherProject,
  ]);
  expect(result.removedBlocks).toBe(2);
  expect(result.removedBytes).toBe(
    Buffer.byteLength(old.content + current.content),
  );
  expect(consolidateRequestBlocks(result.blocks).blocks).toEqual(result.blocks);
});

it("defaults to the baseline and recognizes an explicit shadow stage", () => {
  expect(managedContextPolicy({})).toMatchObject({ mode: "legacy", stage: 4 });
  expect(
    managedContextPolicy({
      CHAREH_MANAGED_CONTEXT_MODE: "shadow",
      CHAREH_MANAGED_CONTEXT_STAGE: "2",
    }),
  ).toMatchObject({ mode: "shadow", stage: 2 });
});
