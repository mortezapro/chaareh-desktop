import { describe, expect, it } from "vitest";
import {
  buildModelPickerCatalog,
  type ModelPickerCatalogInput,
} from "./catalog";
import type { LanguageModel, LanguageModelProvider } from "@/ipc/types";

const cloud = (apiName: string, dollarSigns?: number): LanguageModel => ({
  apiName,
  displayName: apiName,
  type: "cloud",
  dollarSigns,
});
const providers: LanguageModelProvider[] = [
  { id: "openai", name: "OpenAI", type: "cloud", gatewayPrefix: "" },
  { id: "google", name: "Google", type: "cloud", gatewayPrefix: "gemini/" },
  {
    id: "custom",
    name: "Custom",
    type: "custom",
    apiBaseUrl: "https://example.test/v1",
  },
];
function input(
  overrides: Partial<ModelPickerCatalogInput> = {},
): ModelPickerCatalogInput {
  return {
    settings: { recentModels: [] },
    selectedModel: { provider: "openai", name: "gpt" },
    modelsByProviders: {
      openai: [cloud("gpt", 3)],
      google: [cloud("gemini", 3)],
    },
    providers,
    isProviderSetup: () => true,
    loading: false,
    settingsLoading: false,
    modelsByProvidersError: null,
    providersError: null,
    hasProGatewayConnection: false,
    ollamaModels: [],
    lmStudioModels: [],
    ollamaLoading: false,
    lmStudioLoading: false,
    ollamaError: null,
    lmStudioError: null,
    localProvidersLoaded: { ollama: true, lmstudio: true },
    ...overrides,
  };
}

describe("model picker catalog", () => {
  it("groups prices and puts OpenAI first for equal tiers", () => {
    const result = buildModelPickerCatalog(
      input({
        modelsByProviders: {
          google: [cloud("expensive", 6), cloud("gemini", 3)],
          openai: [cloud("gpt", 3), cloud("cheap", 1)],
        },
      }),
    );
    expect(
      result.cloudCatalogGroups.map((group) =>
        group.entries.map((entry) => entry.model.apiName),
      ),
    ).toEqual([["expensive"], ["gpt", "gemini"], ["cheap"]]);
  });

  it("keeps disconnected recents persisted while omitting their menu entries", () => {
    const recent = { provider: "openai", name: "gpt" };
    const result = buildModelPickerCatalog(
      input({
        settings: { recentModels: [recent] },
        isProviderSetup: () => false,
      }),
    );
    expect(result.recentModelEntries).toEqual([]);
    expect(result.cloudCatalogGroups).toEqual([]);
    expect(result.normalizedRecentModels).toEqual([recent]);
  });

  it("normalizes legacy custom identities without conflating duplicate API names", () => {
    const custom: LanguageModel[] = [
      { id: 1, type: "custom", apiName: "shared", displayName: "First" },
      { id: 2, type: "custom", apiName: "shared", displayName: "Second" },
    ];
    const result = buildModelPickerCatalog(
      input({
        settings: {
          recentModels: [
            { provider: "custom", name: "shared" },
            { provider: "custom", name: "shared", customModelId: 2 },
          ],
        },
        modelsByProviders: { custom },
      }),
    );
    expect(result.normalizedRecentModels).toEqual([
      { provider: "custom", name: "shared", customModelId: 1 },
      { provider: "custom", name: "shared", customModelId: 2 },
    ]);
    expect(
      result.recentModelEntries.map((entry) => entry.model.displayName),
    ).toEqual(["First", "Second"]);
  });

  it("does not delete unresolved built-in identities from the smaller fallback catalog", () => {
    const missing = { provider: "openai", name: "remote-only" };
    const result = buildModelPickerCatalog(
      input({ settings: { recentModels: [missing] } }),
    );
    expect(result.recentModelEntries).toEqual([]);
    expect(result.normalizedRecentModels).toEqual([missing]);
  });

  it("only prunes missing local identities after successful discovery", () => {
    const recent = { provider: "ollama", name: "local" };
    const config = input({
      settings: { recentModels: [recent] },
      ollamaError: new Error("offline"),
    });
    expect(buildModelPickerCatalog(config).normalizedRecentModels).toEqual([
      recent,
    ]);
    expect(
      buildModelPickerCatalog({ ...config, ollamaError: null })
        .normalizedRecentModels,
    ).toEqual([]);
  });

  it("hides a cached local model until this menu's discovery completes", () => {
    const config = input({
      settings: { recentModels: [{ provider: "ollama", name: "local" }] },
      ollamaModels: [
        { provider: "ollama", modelName: "local", displayName: "Local" },
      ],
      localProvidersLoaded: { ollama: false, lmstudio: true },
    });
    expect(buildModelPickerCatalog(config).recentModelEntries).toEqual([]);
    expect(
      buildModelPickerCatalog({
        ...config,
        localProvidersLoaded: { ollama: true, lmstudio: true },
      }).recentModelEntries,
    ).toHaveLength(1);
  });

  it("does not copy per-chat effort into a fallback recent identity", () => {
    const selected = { provider: "openai", name: "gpt", effortLevel: "high" };
    expect(
      buildModelPickerCatalog(input({ settings: {}, selectedModel: selected }))
        .normalizedRecentModels,
    ).toEqual([{ provider: "openai", name: "gpt" }]);
  });

  it("retains custom history when catalog loading fails", () => {
    const recent = { provider: "custom", name: "missing", customModelId: 3 };
    const result = buildModelPickerCatalog(
      input({
        settings: { recentModels: [recent] },
        modelsByProvidersError: new Error("offline"),
      }),
    );
    expect(result.normalizedRecentModels).toEqual([recent]);
    expect(result.recentModelEntries).toEqual([]);
  });
});
