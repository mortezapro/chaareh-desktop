import { createHash } from "node:crypto";

export type TracePurpose =
  | "main"
  | "compaction"
  | "subagent"
  | "summary"
  | "unknown";
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Provenance only. Never changes task funding, run identity or provider input. */
export function executionTrace(input: {
  account: string;
  requestId: string;
  rootRequestId?: string;
  purpose: TracePurpose;
  clientVersion: string;
  contextMode?: string;
  contextStage?: string;
}) {
  const root = input.rootRequestId ?? input.requestId;
  const identity = (request: string, purpose: string) =>
    digest(JSON.stringify(["execution_v1", input.account, request, purpose]));
  const mode = ["optimized", "shadow"].includes(input.contextMode ?? "")
    ? input.contextMode!
    : "legacy";
  const stage = ["1", "2", "3", "4"].includes(input.contextStage ?? "")
    ? input.contextStage!
    : "4";
  return {
    requestId: identity(root, "request"),
    activityId: identity(input.requestId, input.purpose),
    ...(input.purpose !== "main" && {
      parentActivityId: identity(root, "main"),
    }),
    purpose: input.purpose,
    clientVersion: /^[a-zA-Z0-9._+-]{1,80}$/.test(input.clientVersion)
      ? input.clientVersion
      : "unknown",
    contextPolicy: `${mode}.stage${stage}.v1`,
    promptVersion: "managed.v1",
  };
}
