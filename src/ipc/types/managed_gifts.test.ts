// @vitest-environment node
import { expect, test } from "vitest";
import { managedAIContracts } from "./managed_ai";

test("managed usage accepts gift subscriptions without treating credits as token allowance", () => {
  const result = managedAIContracts.usage.output.parse([
    {
      subscriptionId: "53376a9e-159a-4d11-987a-ec55e69c9a96",
      teamId: null,
      kind: "gift",
      remaining: 0,
      reserved: 0,
      limit: 0,
      used: 0,
      endsAt: "2026-11-29T00:00:00Z",
      status: "active",
      accountingVersion: "credits_v1",
      unit: "credits",
    },
  ]);
  expect(result[0].kind).toBe("gift");
  expect(result[0].accountingVersion).toBe("credits_v1");
});
