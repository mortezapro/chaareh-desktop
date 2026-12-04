import { describe, expect, it } from "vitest";
import {
  ProjectDeploymentSchema,
  ProjectIntegrationSchema,
} from "./project_integration";

describe("ProjectIntegrationSchema", () => {
  it("accepts a secret-free project integration projection", () => {
    expect(
      ProjectIntegrationSchema.parse({
        provider: "zarinpal",
        enabled: true,
        settings: { sandbox: false },
        status: "connected",
        hasSecret: true,
      }),
    ).toEqual(
      expect.objectContaining({ provider: "zarinpal", status: "connected" }),
    );
  });

  it("rejects credentials accidentally returned as top-level fields", () => {
    expect(() =>
      ProjectIntegrationSchema.parse({
        provider: "melipayamak",
        enabled: true,
        settings: { senderNumber: "5000" },
        status: "connected",
        hasSecret: true,
        password: "must-not-cross-ipc",
      }),
    ).toThrow();
  });

  it("accepts a sanitized deployment status", () => {
    expect(
      ProjectDeploymentSchema.parse({
        id: "deployment-1",
        provider: "arvancloud",
        status: "needs_dns",
        targetUrl: null,
      }),
    ).toEqual(expect.objectContaining({ status: "needs_dns" }));
  });

  it("rejects secrets in deployment responses", () => {
    expect(() =>
      ProjectDeploymentSchema.parse({
        id: "deployment-1",
        provider: "liara",
        status: "deploying",
        apiToken: "must-not-cross-ipc",
      }),
    ).toThrow();
  });
});
