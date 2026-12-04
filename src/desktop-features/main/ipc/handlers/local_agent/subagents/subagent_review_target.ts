import { eq } from "drizzle-orm";
import { db } from "@/db";
import { agentThreads, chats } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import { getcharehAppPath } from "@/paths/paths";
import { buildReviewTarget, type ReviewTarget } from "./review_target";
import { applyThreadLifecycle } from "./subagent_store";

export async function buildCoordinatedReviewTarget(params: {
  chatId: number;
  baseCommit?: string | null;
  targetCommit?: string | null;
}): Promise<{ target: ReviewTarget; appId: number; appPath: string }> {
  const initial = await db.query.chats.findFirst({
    where: eq(chats.id, params.chatId),
    with: { app: true },
  });
  if (!initial?.app) {
    throw new charehError("Chat app not found.", charehErrorKind.NotFound);
  }
  return appOperationCoordinator.run(
    {
      appId: initial.app.id,
      operation: "build sub-agent review target",
      resources: [readAppResource("app-path"), readAppResource("repository")],
      refuseWhenRecording: "review these changes",
    },
    async () => {
      const current = await db.query.chats.findFirst({
        where: eq(chats.id, params.chatId),
        with: { app: true },
      });
      if (!current?.app || current.app.id !== initial.app.id) {
        throw new charehError("Chat app not found.", charehErrorKind.NotFound);
      }
      const appPath = getcharehAppPath(current.app.path);
      return {
        appId: current.app.id,
        appPath,
        target: await buildReviewTarget({
          appPath,
          baseCommit: params.baseCommit,
          targetCommit: params.targetCommit,
        }),
      };
    },
  );
}

export async function markReviewOutdated(
  thread: typeof agentThreads.$inferSelect,
  error: string,
): Promise<void> {
  await applyThreadLifecycle(thread, { type: "MARK_REVIEW_OUTDATED", error });
}
