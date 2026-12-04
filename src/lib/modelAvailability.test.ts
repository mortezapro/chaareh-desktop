import { describe, expect, it } from "vitest";
import { canUseCatalogProvider } from "./modelAvailability";
import type { LanguageModelProvider } from "@/ipc/types";

describe("catalog provider eligibility", () => {
  const cloud: LanguageModelProvider = {
    id: "openai",
    name: "OpenAI",
    type: "cloud",
    gatewayPrefix: "",
  };
  const eligible = (
    provider: LanguageModelProvider | undefined,
    configured = false,
    proEnabled = false,
    loading = false,
  ) => canUseCatalogProvider({ provider, configured, proEnabled, loading });

  it("requires a configured provider or a supported Pro gateway", () => {
    expect(eligible(cloud)).toBe(false);
    expect(eligible(cloud, true)).toBe(true);
    expect(eligible(cloud, false, true)).toBe(true);
    expect(eligible({ ...cloud, gatewayPrefix: undefined }, false, true)).toBe(
      false,
    );
  });

  it("requires both endpoint and credentials for custom providers, even with Pro", () => {
    const custom: LanguageModelProvider = {
      id: "custom",
      name: "Custom",
      type: "custom",
      apiBaseUrl: "https://example.test/v1",
    };
    expect(eligible(custom, false, true)).toBe(false);
    expect(eligible(custom, true)).toBe(true);
    expect(eligible({ ...custom, apiBaseUrl: " " }, true)).toBe(false);
  });

  it("does not infer eligibility while configuration is loading or unknown", () => {
    expect(eligible(cloud, true, true, true)).toBe(false);
    expect(eligible(undefined, true, true)).toBe(false);
  });
});
