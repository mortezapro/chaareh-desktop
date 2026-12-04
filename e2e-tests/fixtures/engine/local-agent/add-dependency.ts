import type { LocalAgentFixture } from "../../../../testing/fake-llm-server/localAgentTypes";

export const fixture: LocalAgentFixture = {
  description: "Add a dependency that requires consent",
  turns: [
    {
      text: "I'll add a dependency to your project.",
      toolCalls: [
        {
          name: "add_dependency",
          args: {
            packages: ["chareh-test-consent-package"],
          },
        },
      ],
    },
    {
      text: "Dependency added done.",
    },
  ],
};

