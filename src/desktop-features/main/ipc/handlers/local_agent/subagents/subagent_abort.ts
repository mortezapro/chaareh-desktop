import { charehError, charehErrorKind } from "@/errors/chareh_error";

export const SAFE_ABORT_BARRIER_MAX_WAIT_MS = 31 * 1000;

export async function waitForSafeAbortDrain(
  waitForSafeAbort?: () => Promise<void>,
): Promise<void> {
  if (!waitForSafeAbort) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      waitForSafeAbort(),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, SAFE_ABORT_BARRIER_MAX_WAIT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/**
 * Resolve with `promise`, or reject after `signal` aborts and the optional
 * safety barrier settles. The barrier lets a writable caller drain an atomic
 * mutation before cancellation unwinds its lease. The listener is removed on
 * settle so the signal does not retain the promise.
 */
export function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  waitForSafeAbort?: () => Promise<void>,
): Promise<T> {
  if (!signal) return promise;
  const drain = () => waitForSafeAbortDrain(waitForSafeAbort);
  if (signal.aborted) {
    // The caller is no longer awaiting the original promise, so attach a
    // rejection handler before returning the cancellation result.
    void promise.catch(() => {});
    return drain().then(() => {
      throw new charehError(
        "Sub-agent run aborted.",
        charehErrorKind.UserCancelled,
      );
    });
  }
  return new Promise<T>((resolve, reject) => {
    let aborted = false;
    let settled = false;
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      complete();
    };
    const onAbort = () => {
      aborted = true;
      void drain().then(
        () => {
          finish(() =>
            reject(
              new charehError(
                "Sub-agent run aborted.",
                charehErrorKind.UserCancelled,
              ),
            ),
          );
        },
        (error) => finish(() => reject(error)),
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        if (!aborted) finish(() => resolve(value));
      },
      (error) => {
        if (!aborted) finish(() => reject(error));
      },
    );
  });
}

export async function waitForAbortableDelay(
  delayMs: number,
  abortSignal?: AbortSignal,
): Promise<void> {
  if (!abortSignal) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return;
  }
  assertAutoReviewNotAborted(abortSignal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      abortSignal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new charehError(
          "Waiting for sub-agents was cancelled.",
          charehErrorKind.UserCancelled,
        ),
      );
    };
    abortSignal.addEventListener("abort", onAbort, { once: true });
  });
}

export function assertAutoReviewNotAborted(abortSignal?: AbortSignal): void {
  if (!abortSignal?.aborted) return;
  throw new charehError(
    "Waiting for sub-agents was cancelled.",
    charehErrorKind.UserCancelled,
  );
}
