import { expect, it } from "vitest";
import { legacyAssistantHistory } from "./legacy_assistant_history";
it("removes leaked reasoning and large tool bodies while retaining operation references", () => {
  const history =
    '<think>private reasoning</think>Changed layout.<chareh-git operation="status">' +
    "dependency path ".repeat(10000) +
    "</chareh-git>";
  const result = legacyAssistantHistory(history);
  expect(result).not.toContain("private reasoning");
  expect(result).not.toContain("dependency path");
  expect(result).toContain("Changed layout.");
  expect(result).toContain('operation="status"');
  expect(result).toContain("uncertain operations");
  expect(result.length).toBeLessThan(12000);
});
it("leaves ordinary messages intact", () =>
  expect(legacyAssistantHistory("Done.")).toBe("Done."));
