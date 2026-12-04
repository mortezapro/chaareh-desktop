import { describe, expect, it } from "vitest";
import {
  shouldRetryTransientStreamError,
  getErrorMessageWithDetails,
  buildPreExecutionToolErrorStatus,
} from "./agent_stream_errors";

describe("local agent stream recovery policy", () => {
  it.each([
    { statusCode: 429 },
    { response: { status: 503 } },
    { error: new TypeError("terminated") },
    { code: "ECONNRESET" },
  ])("allows a bounded retry for transient failure %j", (error) => {
    expect(
      shouldRetryTransientStreamError({ error, retryCount: 2, aborted: false }),
    ).toBe(true);
    expect(
      shouldRetryTransientStreamError({ error, retryCount: 3, aborted: false }),
    ).toBe(false);
    expect(
      shouldRetryTransientStreamError({ error, retryCount: 0, aborted: true }),
    ).toBe(false);
  });

  it("does not retry an ordinary validation failure", () => {
    expect(
      shouldRetryTransientStreamError({
        error: { statusCode: 400, message: "invalid input" },
        retryCount: 0,
        aborted: false,
      }),
    ).toBe(false);
  });

  it("only includes provider response bodies for recognizable free-model quota failures", () => {
    expect(
      getErrorMessageWithDetails({
        message: "request failed",
        responseBody: "private provider diagnostic",
      }),
    ).toBe("request failed");
    const body = '{"code":"FREE_MODEL_QUOTA_EXCEEDED"}';
    expect(
      getErrorMessageWithDetails({
        message: "request failed",
        cause: { responseBody: body },
      }),
    ).toBe(`request failed\n\nDetails: ${body}`);
  });

  it("escapes tool failures and bounds their persisted status text", () => {
    const status = buildPreExecutionToolErrorStatus(
      'tool"<&',
      "<private>&" + "x".repeat(10_000),
    );
    expect(status).toContain("&quot;");
    expect(status).toContain("&lt;private&gt;&amp;");
    expect(status).not.toContain("<private>");
    expect(status).toContain("[truncated]");
    expect(status.length).toBeLessThan(4300);
  });
});
