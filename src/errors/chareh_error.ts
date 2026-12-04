/**
 * Classified application errors for IPC/main-process code.
 * Use {@link charehError} with a {@link charehErrorKind} so telemetry can ignore
 * high-volume, non-actionable failures (see `shouldFilterTelemetryException`).
 */

export enum charehErrorKind {
  Validation = "validation",
  NotFound = "not_found",
  Auth = "auth",
  Precondition = "precondition",
  Conflict = "conflict",
  UserCancelled = "user_cancelled",
  RateLimited = "rate_limited",
  /** Upstream failures; reported to PostHog by default unless you add finer metadata later. */
  External = "external",
  /** Bugs, invariant violations, unexpected failures — always reported. */
  Internal = "internal",
  /** Unclassified; treated as reportable until call sites are migrated. */
  Unknown = "unknown",
}

const TELEMETRY_FILTERED_KINDS: ReadonlySet<charehErrorKind> = new Set([
  charehErrorKind.Validation,
  charehErrorKind.NotFound,
  charehErrorKind.Auth,
  charehErrorKind.Precondition,
  charehErrorKind.Conflict,
  charehErrorKind.UserCancelled,
  charehErrorKind.RateLimited,
]);

/**
 * Returns true if this kind should not be sent to PostHog as an `$exception` event.
 */
export function ischarehErrorKindFilteredFromTelemetry(
  kind: charehErrorKind,
): boolean {
  return TELEMETRY_FILTERED_KINDS.has(kind);
}

export class charehError extends Error {
  readonly kind: charehErrorKind;
  readonly cause?: unknown;

  constructor(
    message: string,
    kind: charehErrorKind,
    options?: { cause?: unknown },
  ) {
    super(message);
    this.name = "charehError";
    this.kind = kind;
    this.cause = options?.cause;
  }
}

export function ischarehError(error: unknown): error is charehError {
  return error instanceof charehError;
}
