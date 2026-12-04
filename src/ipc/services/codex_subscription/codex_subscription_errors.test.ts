import { describe, expect, it } from "vitest";
import { getCodexSubscriptionUserFacingError } from "./codex_subscription_errors";

describe("getCodexSubscriptionUserFacingError", () => {
  it("never exposes English Codex implementation errors to the user", () => {
    expect(
      getCodexSubscriptionUserFacingError(
        new Error(
          "Codex RPC request handler already registered: item/commandExecution/requestApproval",
        ),
      ),
    ).toBe("در ارتباط با دستیار هوشمند خطایی رخ داد. لطفاً دوباره تلاش کنید.");
  });
});
