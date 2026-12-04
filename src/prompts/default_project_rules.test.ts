import { expect, it } from "vitest";
import { DEFAULT_PROJECT_RULES } from "./default_project_rules";
import { constructLocalAgentPrompt } from "./local_agent_prompt";
it("does not tell an unknown project that dependencies or a page entry are preinstalled", () => {
  expect(DEFAULT_PROJECT_RULES).not.toContain("ALREADY have");
  expect(DEFAULT_PROJECT_RULES).not.toContain("src/pages/Index.tsx");
  const prompt = constructLocalAgentPrompt(undefined);
  expect(prompt).toContain("Do NOT assume");
  expect(prompt).toContain("actual package.json");
});
