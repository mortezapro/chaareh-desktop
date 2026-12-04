import { describe, expect, it } from "vitest";
import { getEffectiveDefaultChatMode, type UserSettings } from "./schemas";
describe("fixed default chat mode", () => {
  it.each(["build", "ask", "plan", "local-agent", undefined])(
    "uses Agent with stored default %s",
    (defaultChatMode) => {
      expect(
        getEffectiveDefaultChatMode({ defaultChatMode } as UserSettings, {}),
      ).toBe("local-agent");
    },
  );
});
