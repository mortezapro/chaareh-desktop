import { describe, expect, it } from "vitest";
import type { UserSettings } from "./schemas";
import { getHomeDefaultChatMode } from "./homeChatMode";

describe("getHomeDefaultChatMode", () => {
  it("uses local agent after چاره Pro setup", () => {
    const settings = {
      enablecharehPro: true,
      enableAutoUpdate: true,
      providerSettings: { auto: { apiKey: { value: "chareh-pro-key" } } },
      selectedModel: { provider: "auto", name: "auto" },
      selectedTemplateId: "react",
    } as UserSettings;

    expect(getHomeDefaultChatMode(settings, {})).toBe("local-agent");
  });

  it("preserves a Basic Agent default for free users", () => {
    const settings = {
      defaultChatMode: "local-agent",
      enablecharehPro: false,
      enableAutoUpdate: true,
      providerSettings: {},
      selectedModel: { provider: "anthropic", name: "claude" },
      selectedTemplateId: "react",
    } as UserSettings;

    expect(getHomeDefaultChatMode(settings, {})).toBe("local-agent");
  });
});
