import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getPath: () => process.env.CHAREH_TELEMETRY_TEST_DIR!,
    getVersion: () => "1.2.3",
  },
}));
vi.mock("electron-log", () => ({
  default: { scope: () => ({ warn: vi.fn(), debug: vi.fn() }) },
}));

const settings = {
  telemetryConsent: "opted_in",
  telemetryUserId: "550e8400-e29b-41d4-a716-446655440001",
};

describe("chareh telemetry queue", () => {
  beforeEach(() => {
    process.env.CHAREH_TELEMETRY_TEST_DIR = fs.mkdtempSync(
      path.join(os.tmpdir(), "chareh-telemetry-"),
    );
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(process.env.CHAREH_TELEMETRY_TEST_DIR!, {
      recursive: true,
      force: true,
    });
    delete process.env.CHAREH_TELEMETRY_TEST_DIR;
  });

  it("does not lose an event appended while a flush is in flight", async () => {
    let releaseFirst!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      releaseFirst = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValue(
        new Response(
          JSON.stringify({ accepted: 1, duplicate: 0, rejected: 0 }),
          { status: 202 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const telemetry = await import("./chareh_telemetry");
    telemetry.recordCharehTelemetry(settings, "available");
    telemetry.recordCharehTelemetry(settings, "downloaded");
    releaseFirst(
      new Response(JSON.stringify({ accepted: 1, duplicate: 0, rejected: 0 }), {
        status: 202,
      }),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).eventType).toBe(
      "downloaded",
    );
  });

  it("never forwards arbitrary error text", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const telemetry = await import("./chareh_telemetry");
    telemetry.recordCharehTelemetry(settings, "failed", {
      errorCode: "Bearer secret https://example.test/C:/Users/alice",
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const body = String(fetchMock.mock.calls[0][1]?.body);
    expect(body).not.toContain("secret");
    expect(body).not.toContain("example.test");
    expect(JSON.parse(body).errorCode).toBe("unknown");
  });
});
