import type { ModelMessage } from "ai";
import { escapeXmlAttr, escapeXmlContent } from "./tools/types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const MAX_TERMINATED_STREAM_RETRIES = 3;

export const MAX_ERROR_RESPONSE_BODY_DEPTH = 5;

export const STREAM_RETRY_BASE_DELAY_MS = 400;

export const STREAM_CONTINUE_MESSAGE =
  "[System] Your previous response stream was interrupted by a transient network error. Continue from exactly where you left off and do not repeat text that has already been sent.";

export const TOOL_ERROR_STATUS_MAX_CHARS = 4_000;

export const RETRYABLE_STREAM_ERROR_STATUS_CODES = new Set([
  408, 429, 500, 502, 503, 504,
]);

export const RETRYABLE_STREAM_ERROR_PATTERNS = [
  "server_error",
  "internal server error",
  "service unavailable",
  "bad gateway",
  "gateway timeout",
  "too many requests",
  "rate_limit",
  "overloaded",
  "econnrefused",
  "enotfound",
  "econnreset",
  "epipe",
  "etimedout",
];

// Markers that identify the engine's free-model quota error in a response
// body. We only surface raw response bodies for this case so the renderer's
// ChatErrorBox can recognize the quota error; other errors keep their normal
// (non-verbose) message.
export const FREE_MODEL_QUOTA_MARKERS = [
  "chareh_free_model_quota_exceeded",
  "FREE_MODEL_QUOTA_EXCEEDED",
  "چاره Free has reached its daily limit.",
  "چاره Free limit",
];

export function buildPreExecutionToolErrorStatus(
  toolName: string,
  error: unknown,
): string {
  const fullMessage = getErrorMessage(error);
  const message =
    fullMessage.length > TOOL_ERROR_STATUS_MAX_CHARS
      ? `${fullMessage.slice(0, TOOL_ERROR_STATUS_MAX_CHARS)}…[truncated]`
      : fullMessage;
  return `<chareh-status title="${escapeXmlAttr(`Tool "${toolName}" failed`)}" state="error">\n${escapeXmlContent(message)}\n</chareh-status>`;
}

export function buildTerminatedRetryContinuationInstruction(): ModelMessage {
  return {
    role: "user",
    content: [{ type: "text", text: STREAM_CONTINUE_MESSAGE }],
  };
}

export function unwrapStreamError(error: unknown): unknown {
  if (isRecord(error) && "error" in error) {
    return error.error;
  }
  return error;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  if (typeof error === "string") {
    return error;
  }
  if (isRecord(error)) {
    if (typeof error.message === "string" && error.message.length > 0) {
      return error.message;
    }
    if ("error" in error) {
      return getErrorMessage(error.error);
    }
    if ("cause" in error) {
      return getErrorMessage(error.cause);
    }
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function getErrorResponseBody(
  error: unknown,
  depth = 0,
): string | undefined {
  if (!isRecord(error) || depth > MAX_ERROR_RESPONSE_BODY_DEPTH) {
    return undefined;
  }
  if (typeof error.responseBody === "string" && error.responseBody.length > 0) {
    return error.responseBody;
  }
  if ("error" in error) {
    const nested = getErrorResponseBody(error.error, depth + 1);
    if (nested) {
      return nested;
    }
  }
  if ("cause" in error) {
    return getErrorResponseBody(error.cause, depth + 1);
  }
  return undefined;
}

export function getErrorMessageWithDetails(error: unknown): string {
  const message = getErrorMessage(error);
  const responseBody = getErrorResponseBody(error);
  if (!responseBody || message.includes(responseBody)) {
    return message;
  }
  const isFreeModelQuotaBody = FREE_MODEL_QUOTA_MARKERS.some((marker) =>
    responseBody.includes(marker),
  );
  if (!isFreeModelQuotaBody) {
    return message;
  }
  return `${message}\n\nDetails: ${responseBody}`;
}

export function isTerminatedStreamError(error: unknown): boolean {
  const normalized = unwrapStreamError(error);
  const message = getErrorMessage(normalized).toLowerCase();
  if (message.includes("typeerror: terminated") || message === "terminated") {
    return true;
  }
  const cause =
    isRecord(normalized) && "cause" in normalized
      ? normalized.cause
      : undefined;
  if (cause) {
    return isTerminatedStreamError(cause);
  }
  return false;
}

export function isRetryableProviderStreamError(error: unknown): boolean {
  const normalized = unwrapStreamError(error);
  if (!isRecord(normalized)) {
    return false;
  }

  const statusCode =
    (typeof normalized.statusCode === "number" && normalized.statusCode) ||
    (typeof normalized.status === "number" && normalized.status) ||
    (isRecord(normalized.response) &&
    typeof normalized.response.status === "number"
      ? normalized.response.status
      : undefined);

  if (
    typeof statusCode === "number" &&
    (statusCode >= 500 || RETRYABLE_STREAM_ERROR_STATUS_CODES.has(statusCode))
  ) {
    return true;
  }

  const errorString =
    [
      typeof normalized.message === "string" ? normalized.message : undefined,
      typeof normalized.code === "string" ? normalized.code : undefined,
      typeof normalized.type === "string" ? normalized.type : undefined,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase() || getErrorMessage(normalized).toLowerCase();

  return RETRYABLE_STREAM_ERROR_PATTERNS.some((pattern) =>
    errorString.includes(pattern),
  );
}

export function shouldRetryTransientStreamError(params: {
  error: unknown;
  retryCount: number;
  aborted: boolean;
}): boolean {
  const { error, retryCount, aborted } = params;
  return (
    !aborted &&
    retryCount < MAX_TERMINATED_STREAM_RETRIES &&
    (isTerminatedStreamError(error) || isRetryableProviderStreamError(error))
  );
}

export async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}
