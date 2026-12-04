import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { managedAIContracts } from "../types/managed_ai";
import type { TaskObservation } from "../types/task_experience";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { withLock } from "../utils/lock_utils";
import { microcredits } from "../types/credits";

type Preview = z.infer<typeof managedAIContracts.preview.output>;
type ReviewResult = boolean | { cap: string };
const observations = new Map<string, TaskObservation>();
const caps = new Map<string, string>();
const approvals = new Map<
  string,
  {
    id: string;
    preview: Preview;
    expiresAt: string;
    settle: (decision: ReviewResult) => void;
  }
>();
const active = new Map<string, number>();
export function observeTask(
  key: string,
  phase: TaskObservation["phase"],
  extra: Partial<TaskObservation> = {},
) {
  observations.set(key, {
    completedTools: observations.get(key)?.completedTools ?? 0,
    ...extra,
    phase,
    updatedAt: new Date().toISOString(),
  });
}
export function taskObservation(key: string) {
  return observations.get(key) ?? null;
}
export function taskCap(key: string) {
  return caps.get(key);
}
export function setTaskCap(key: string, cap: string) {
  if (BigInt(cap) < 0n)
    throw new charehError(
      "Choose a nonnegative spending cap; zero removes the cap.",
      charehErrorKind.Validation,
    );
  caps.set(key, cap);
}
export function taskIsActive(key: string) {
  return active.has(key);
}
export function activateTask(key: string) {
  active.set(key, (active.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (active.get(key) ?? 1) - 1;
    if (count <= 0) active.delete(key);
    else active.set(key, count);
  };
}
export function taskApproval(key: string) {
  const value = approvals.get(key);
  return value
    ? { id: value.id, preview: value.preview, expiresAt: value.expiresAt }
    : null;
}
export function requestTaskReestimate(key: string, id: string, cap: string) {
  const value = pendingApproval(key, id);
  if (
    value.preview.unit !== "credits" ||
    !microcredits.safeParse(cap).success ||
    BigInt(cap) < 0n
  )
    throw new charehError(
      "Choose a nonnegative credit spending cap; zero removes the cap.",
      charehErrorKind.Validation,
    );
  value.settle({ cap });
}
export function resolveTaskApproval(
  key: string,
  id: string,
  approved: boolean,
) {
  pendingApproval(key, id).settle(approved);
}
function pendingApproval(key: string, id: string) {
  const value = approvals.get(key);
  if (!value || value.id !== id || Date.parse(value.expiresAt) <= Date.now()) {
    if (value?.id === id) value.settle(false);
    throw new charehError(
      "This estimate is no longer awaiting approval.",
      charehErrorKind.Conflict,
    );
  }
  return value;
}
export async function awaitTaskApproval(
  key: string,
  preview: Preview,
  signal?: AbortSignal,
) {
  return withLock(`task-approval:${key}`, async () => {
    observeTask(key, "approval");
    const approved = await new Promise<ReviewResult>((resolve) => {
      const settle = (value: ReviewResult) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        approvals.delete(key);
        resolve(value);
      };
      const abort = () => settle(false);
      const timer = setTimeout(abort, 10 * 60 * 1000);
      approvals.set(key, {
        id: randomUUID(),
        preview,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        settle,
      });
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
    });
    if (!approved) {
      observeTask(key, "interrupted", { error: "cost_review_cancelled" });
      throw new charehError("Run cancelled.", charehErrorKind.UserCancelled);
    }
    return approved === true ? undefined : approved;
  });
}
