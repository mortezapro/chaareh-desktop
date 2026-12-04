import { describe, expect, it } from "vitest";
import { isVisibleSuggestedAction } from "./suggestedActions";

describe("suggested actions", () => {
  it("hides generic prompts while keeping contextual recovery actions", () => {
    expect(
      [
        { id: "keep-going" },
        { id: "write-code-properly" },
        { id: "add-typescript" },
        { id: "rebuild" },
        { id: "restart" },
        { id: "refresh" },
        { id: "refactor-file", path: "src/App.tsx" },
        { id: "summarize-in-new-chat" },
      ]
        .filter((action) =>
          isVisibleSuggestedAction(
            action as Parameters<typeof isVisibleSuggestedAction>[0],
          ),
        )
        .map((action) => action.id),
    ).toEqual([
      "rebuild",
      "restart",
      "refresh",
      "refactor-file",
      "summarize-in-new-chat",
    ]);
  });
});
