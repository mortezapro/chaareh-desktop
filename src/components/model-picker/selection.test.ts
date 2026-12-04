import { describe, expect, it } from "vitest";
import { planModelSelection } from "./selection";
import { getModelPreferenceKey } from "@/lib/modelEffort";
import type { LargeLanguageModel } from "@/lib/schemas";

describe("model selection policy", () => {
  const model = { provider: "openai", name: "gpt-5" };
  const defaults = {
    settings: {},
    model,
    selectedMode: "build" as const,
    establishedChat: false,
    recentModels: [],
  };

  it("updates the active chat without replacing global model or mode defaults", () => {
    const plan = planModelSelection({ ...defaults, establishedChat: true });
    expect(plan.chatUpdate).toEqual({
      modelSelection: { ...model, effortLevel: "medium" },
    });
    expect(plan.settingsUpdate).toEqual({ recentModels: [model] });
  });

  it("updates global selection for a new chat", () => {
    const plan = planModelSelection(defaults);
    expect(plan.chatUpdate).toBeUndefined();
    expect(plan.settingsUpdate).toEqual({
      selectedModel: model,
      recentModels: [model],
    });
  });

  it("preserves other effort preferences when remembering an explicit effort", () => {
    const settings = {
      modelEffortPreferences: {
        other: "low",
        [getModelPreferenceKey(model)]: "minimal",
      },
    };
    const plan = planModelSelection({
      ...defaults,
      settings,
      catalogModel: {
        apiName: "gpt-5",
        displayName: "GPT",
        type: "cloud",
        effortSettings: {
          defaultEffortLevel: "minimal",
          possibleEffortLevels: ["minimal", "xhigh"],
        },
      },
      effortLevel: "xhigh",
      rememberEffort: true,
    });
    expect(plan.modelSelection.effortLevel).toBe("xhigh");
    expect(plan.settingsUpdate?.modelEffortPreferences).toEqual({
      other: "low",
      [getModelPreferenceKey(model)]: "xhigh",
    });
    expect(settings.modelEffortPreferences[getModelPreferenceKey(model)]).toBe(
      "minimal",
    );
  });

  it("does not persist an effort preference when simply selecting a model", () => {
    const plan = planModelSelection({
      ...defaults,
      settings: {
        modelEffortPreferences: { [getModelPreferenceKey(model)]: "high" },
      },
    });
    expect(plan.modelSelection.effortLevel).toBe("high");
    expect(plan.settingsUpdate).not.toHaveProperty("modelEffortPreferences");
  });

  it("keeps model and compatible mode together for an established legacy free-model chat", () => {
    const plan = planModelSelection({
      ...defaults,
      model: { provider: "auto", name: "free-pro" },
      establishedChat: true,
    });
    expect(plan.chatUpdate).toEqual({
      modelSelection: {
        provider: "auto",
        name: "free-pro",
        effortLevel: "medium",
      },
      chatMode: "local-agent",
    });
    expect(plan.settingsUpdate).toBeUndefined();
  });

  it("preserves legacy compatibility when updating defaults", () => {
    const plan = planModelSelection({
      ...defaults,
      settings: { defaultChatMode: "build" },
      model: { provider: "auto", name: "free-pro" },
    });
    expect(plan.settingsUpdate).toMatchObject({
      selectedChatMode: "local-agent",
      defaultChatMode: "local-agent",
    });
  });

  it("preserves the historical specific-model fallback when choosing Auto", () => {
    const plan = planModelSelection({
      ...defaults,
      model: { provider: "auto", name: "auto" },
      recentModels: [model],
      establishedChat: true,
    });
    expect(plan.settingsUpdate).toEqual({ recentModels: [model] });
  });

  it("moves the selected identity to the front without merging different custom models", () => {
    const first = { provider: "custom", name: "shared", customModelId: 1 };
    const second = { provider: "custom", name: "shared", customModelId: 2 };
    const recentModels: LargeLanguageModel[] = [first, second, model];
    expect(
      planModelSelection({ ...defaults, model: second, recentModels })
        .settingsUpdate?.recentModels,
    ).toEqual([second, first, model]);
    expect(recentModels).toEqual([first, second, model]);
  });
});
