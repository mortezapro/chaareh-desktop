import type { LocalAgentFixture } from "../../../../testing/fake-llm-server/localAgentTypes";

export const fixture: LocalAgentFixture = {
  description: "List files including ignored .chareh files",
  turns: [
    {
      text: "I'll list all files including the ignored .chareh directory for you.",
      toolCalls: [
        {
          name: "list_files",
          args: {
            directory: ".chareh",
            recursive: true,
            include_ignored: true,
          },
        },
      ],
    },
    {
      text: "Here are the ignored .chareh files.",
    },
  ],
};
