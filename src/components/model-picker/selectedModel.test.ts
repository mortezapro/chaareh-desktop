import { describe, expect, it } from "vitest";
import { getSelectedModelPresentation } from "./selectedModel";

describe("selected model presentation", () => {
  const defaults = {
    settings: {},
    selectedModel: { provider: "openai", name: "gpt" },
    chat: undefined,
    modelsByProviders: undefined,
    codexModels: [],
    claudeModels: [],
    ollamaModels: [],
    lmStudioModels: [],
  };

  it("preserves a chat's effort when its model is temporarily missing from the catalog", () => {
    const result = getSelectedModelPresentation({
      ...defaults,
      chat: {
        modelSelection: { ...defaults.selectedModel, effortLevel: "xhigh" },
      },
    });
    expect(result.selectedEffortLevel).toBe("xhigh");
    expect(result.modelDisplayName).toBe("gpt");
  });

  it("uses custom identity to distinguish models sharing an API name", () => {
    const result = getSelectedModelPresentation({
      ...defaults,
      selectedModel: { provider: "custom", name: "shared", customModelId: 2 },
      modelsByProviders: {
        custom: [
          { id: 1, type: "custom", apiName: "shared", displayName: "First" },
          { id: 2, type: "custom", apiName: "shared", displayName: "Second" },
        ],
      },
    });
    expect(result.modelDisplayName).toBe("Second");
    expect(result.normalizedSelectedModel.customModelId).toBe(2);
  });

  it("normalizes a legacy custom selection when the catalog resolves its identity", () => {
    const result = getSelectedModelPresentation({
      ...defaults,
      selectedModel: { provider: "custom", name: "legacy" },
      modelsByProviders: {
        custom: [
          { id: 7, type: "custom", apiName: "legacy", displayName: "Custom" },
        ],
      },
    });
    expect(result.normalizedSelectedModel).toEqual({
      provider: "custom",
      name: "legacy",
      customModelId: 7,
    });
  });

  it("resolves local and subscription display names without a cloud catalog", () => {
    expect(
      getSelectedModelPresentation({
        ...defaults,
        selectedModel: { provider: "ollama", name: "local" },
        ollamaModels: [
          {
            provider: "ollama",
            modelName: "local",
            displayName: "Local model",
          },
        ],
      }).modelDisplayName,
    ).toBe("Local model");
    expect(
      getSelectedModelPresentation({
        ...defaults,
        selectedModel: {
          provider: "codex-subscription",
          name: "account-model",
        },
        codexModels: [{ id: "account-model", displayName: "Account model" }],
      }).modelDisplayName,
    ).toBe("Account model");
  });
});
