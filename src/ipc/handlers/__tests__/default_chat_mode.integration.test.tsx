import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { cleanup, screen } from "@testing-library/react";

import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { h } from "@/testing/hybrid.setup";
import { writeSettings } from "@/main/settings";
import type { UserSettings } from "@/lib/schemas";
import { ipc } from "@/ipc/types";

const chareh_PRO_SETTINGS: Partial<UserSettings> = {
  enablecharehPro: true,
  providerSettings: {
    auto: {
      apiKey: { value: "testcharehkey" },
    },
  },
  selectedChatMode: "local-agent",
  defaultChatMode: "local-agent",
};

describe("default chat mode selector (integration)", () => {
  let harness: HybridChatHarness;

  beforeAll(async () => {
    harness = await setupHybridChatHarness({
      electronMock: h,
      autoApprove: true,
      chatMode: "local-agent",
      // چاره Pro settings trigger free-quota fetches; route them to the fake
      // engine instead of the real engine.chareh.sh.
      engine: true,
      settings: { isTestMode: true, ...chareh_PRO_SETTINGS },
    });
  }, 60_000);

  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    await harness?.dispose();
  });

  it.each([
    { defaultChatMode: "local-agent", enablecharehPro: true },
    { defaultChatMode: "build", enablecharehPro: false },
    { defaultChatMode: undefined, enablecharehPro: false },
  ] as const)(
    "shows the Agent v2 indicator with stored settings %j",
    async ({ defaultChatMode, enablecharehPro }) => {
      writeSettings({
        enablecharehPro,
        selectedChatMode: defaultChatMode ?? "local-agent",
        defaultChatMode,
      });
      const chatId = await harness.createChat();
      harness.mount({ chatId });

      const indicator = await screen.findByTestId("chat-mode-selector");
      expect(indicator.getAttribute("aria-label")).toBe(
        "حالت گفت‌وگو: Agent v2",
      );
      expect(indicator.textContent).toContain("Agent v2");
      expect(indicator.querySelector("button")).toBeNull();
    },
  );
  it("stores automatic chats as implicit and explicit overrides as latched", async () => {
    const implicitChatId = await ipc.chat.createChat({
      appId: harness.appId,
    });
    const explicitChatId = await ipc.chat.createChat({
      appId: harness.appId,
      initialChatMode: "plan",
    });

    const [implicitChat, explicitChat] = await Promise.all([
      harness.db.query.chats.findFirst({
        where: (chats, { eq }) => eq(chats.id, implicitChatId),
      }),
      harness.db.query.chats.findFirst({
        where: (chats, { eq }) => eq(chats.id, explicitChatId),
      }),
    ]);
    expect(implicitChat?.chatMode).toBeNull();
    expect(explicitChat?.chatMode).toBe("plan");
  });
});
