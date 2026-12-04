import { describe, expect, it, vi } from "vitest";
vi.mock("./service", () => ({ getDatabaseConnection: vi.fn() }));
import { validateDeploymentDatabase } from "./deployment";
describe("database deployment checks", () => {
  it("refuses SQLite on ephemeral storage", () => {
    expect(() =>
      validateDeploymentDatabase(
        { provider: "sqlite", filename: "/data/app.sqlite" },
        "vercel",
      ),
    ).toThrow("persistent storage");
    expect(() =>
      validateDeploymentDatabase(
        { provider: "sqlite", filename: "C:/local/app.sqlite" },
        "coolify",
      ),
    ).toThrow("/data");
  });
  it.each(["mysql", "postgres"] as const)(
    "refuses development loopback hosts for %s",
    (provider) => {
      expect(() =>
        validateDeploymentDatabase({ provider, host: "localhost" }, "coolify"),
      ).toThrow("localhost");
      expect(() =>
        validateDeploymentDatabase(
          { provider, host: "db.example.com" },
          "vercel",
        ),
      ).not.toThrow();
    },
  );
});
