import type { WebContents } from "electron";
import log from "electron-log";

export const logger = log.scope("subagent_manager");

export const eventTargets = new Set<WebContents>();

export function setSubagentEventTarget(target: WebContents): void {
  if (target.isDestroyed() || eventTargets.has(target)) return;
  eventTargets.add(target);
  target.once?.("destroyed", () => eventTargets.delete(target));
}

export function emitSubagentUpdate(chatId: number, threadId: string): void {
  for (const target of eventTargets) {
    if (target.isDestroyed()) {
      eventTargets.delete(target);
      continue;
    }
    try {
      target.send("agent:subagent-update", { chatId, threadId });
    } catch (error) {
      logger.debug(
        "Renderer disappeared while sending sub-agent update",
        error,
      );
    }
  }
}

export function isLiveCaller(callerId: number): boolean {
  return [...eventTargets].some(
    (target) => !target.isDestroyed() && target.id === callerId,
  );
}

export function emit(chatId: number, threadId: string): void {
  emitSubagentUpdate(chatId, threadId);
}
