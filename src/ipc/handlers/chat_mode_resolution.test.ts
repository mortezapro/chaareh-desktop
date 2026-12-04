import { describe, expect, it } from "vitest";

import type { UserSettings } from "@/lib/schemas";
import {
  assertChatModeCompatibleWithModel,
  resolveChatModeForTurn,
} from "./chat_mode_resolution";

function makeFreeProSettings(
  overrides: Partial<UserSettings> = {},
): UserSettings {
  return {
    defaultChatMode: "build",
    enableAutoUpdate: true,
    providerSettings: {},
    selectedModel: { provider: "auto", name: "free-pro" },
    selectedTemplateId: "react",
    ...overrides,
  } as UserSettings;
}

describe("resolveChatModeForTurn", () => {
  it("keeps automatic Free Pro chats out of Build mode", async () => {
    await expect(
      resolveChatModeForTurn({
        storedChatMode: null,
        settings: makeFreeProSettings(),
      }),
    ).resolves.toMatchObject({ mode: "local-agent" });
  });

  it("does not rewrite an explicit Build request", async () => {
    await expect(
      resolveChatModeForTurn({
        requestedChatMode: "build",
        storedChatMode: null,
        settings: makeFreeProSettings(),
      }),
    ).resolves.toMatchObject({ mode: "build" });
  });

  it("rejects an explicit Free Pro Build request before acceptance", () => {
    expect(() =>
      assertChatModeCompatibleWithModel(makeFreeProSettings(), "build"),
    ).toThrow(
      "چاره Free is not available in Build mode. Switch to Agent, Ask, or Plan mode, or choose a paid model.",
    );
  });

  it.each(["plan"] as const)(
    "rejects Codex subscription %s turns before acceptance",
    (mode) => {
      expect(() =>
        assertChatModeCompatibleWithModel(
          makeFreeProSettings({
            selectedModel: {
              provider: "codex-subscription",
              name: "gpt-5-codex",
            },
          }),
          mode,
        ),
      ).toThrow(
        "ChatGPT Plus / Codex models do not support Plan mode. Switch to Agent, Build, or Ask mode.",
      );
    },
  );

  it.each(["local-agent", "ask", "build"] as const)(
    "allows Codex subscription %s turns",
    (mode) => {
      expect(() =>
        assertChatModeCompatibleWithModel(
          makeFreeProSettings({
            selectedModel: {
              provider: "codex-subscription",
              name: "gpt-5-codex",
            },
          }),
          mode,
        ),
      ).not.toThrow();
    },
  );
});
