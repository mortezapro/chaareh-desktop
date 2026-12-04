import { type ActivityHandle } from "./mutation_activity_tracker";

// One process-owned registry shared by admission, execution, queueing and disposal.
// Lifecycle transitions remain owned by controller.ts; these collections track
// live resources and callbacks, not a second copy of persisted thread status.
export const abortControllers = new Map<
  string,
  { controller: AbortController; actorRunId?: string }
>();

export const cancelledThreadIds = new Set<string>();

export const autoFixOwnerByThread = new Map<string, number>();

export const followupRunners = new Map<string, (assignment: string) => void>();

export const followupStarts = new Set<string>();

export const followupCleanupTimers = new Map<
  string,
  ReturnType<typeof setTimeout>
>();

export const activeRunsByChat = new Map<number, Set<string>>();

export const pendingRuns: Array<{
  threadId: string;
  chatId: number;
  source: "model" | "review_button" | "auto_review" | "followup";
  run: () => Promise<void>;
  activity?: ActivityHandle;
}> = [];
