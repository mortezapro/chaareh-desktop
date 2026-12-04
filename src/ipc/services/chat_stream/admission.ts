// A restore must drain existing streams and prevent new ones from entering the
// same app until its Git/database mutation has finished. Counts (rather than a
// Set) make nested/queued guards safe: releasing one guard cannot unblock an
// app while another guard still owns it.
export const streamAdmissionBlockCounts = new Map<number, number>();

export const chatStreamAdmissionBlockCounts = new Map<number, number>();

export const streamAdmissionWaiters = new Map<number, Set<() => void>>();

export const chatStreamAdmissionWaiters = new Map<number, Set<() => void>>();

export function incrementAdmissionBlock(
  blockCounts: Map<number, number>,
  waiters: Map<number, Set<() => void>>,
  key: number,
): () => void {
  blockCounts.set(key, (blockCounts.get(key) ?? 0) + 1);

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;

    const remaining = (blockCounts.get(key) ?? 1) - 1;
    if (remaining <= 0) {
      blockCounts.delete(key);
      const keyWaiters = waiters.get(key);
      waiters.delete(key);
      keyWaiters?.forEach((resolve) => resolve());
    } else {
      blockCounts.set(key, remaining);
    }
  };
}

export function blockNewStreamsForApp(appId: number): () => void {
  return incrementAdmissionBlock(
    streamAdmissionBlockCounts,
    streamAdmissionWaiters,
    appId,
  );
}

export function blockNewStreamsForChat(chatId: number): () => void {
  return incrementAdmissionBlock(
    chatStreamAdmissionBlockCounts,
    chatStreamAdmissionWaiters,
    chatId,
  );
}

export function resolveAllAdmissionWaiters(
  waiters: Map<number, Set<() => void>>,
) {
  for (const keyWaiters of waiters.values()) {
    keyWaiters.forEach((resolve) => resolve());
  }
  waiters.clear();
}

export async function waitForAdmissionBlockToClear({
  blockCounts,
  waiters,
  key,
  signal,
}: {
  blockCounts: Map<number, number>;
  waiters: Map<number, Set<() => void>>;
  key: number;
  signal: AbortSignal;
}): Promise<boolean> {
  if ((blockCounts.get(key) ?? 0) === 0) {
    return true;
  }
  if (signal.aborted) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
      const keyWaiters = waiters.get(key);
      keyWaiters?.delete(onRelease);
      if (keyWaiters?.size === 0) {
        waiters.delete(key);
      }
    };
    const settle = (admitted: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(admitted);
    };
    const onRelease = () => settle(!signal.aborted);
    const onAbort = () => settle(false);

    const keyWaiters = waiters.get(key) ?? new Set<() => void>();
    keyWaiters.add(onRelease);
    waiters.set(key, keyWaiters);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
