import type { LocalAgentFixture } from "../../../../testing/fake-llm-server/localAgentTypes";

// Keep the diagnostics together in the terminal assistant message so the
// renderer can aggregate them, rather than scattering them across tool turns.
export const fixture: LocalAgentFixture = {
  description: "Three runtime diagnostics for the combined fix action",
  turns: [{ text: [
    '<chareh-output type="error" message="First error in Index">Error: First error in Index</chareh-output>',
    '<chareh-output type="error" message="Second error in ErrorComponent">Error: Second error in ErrorComponent</chareh-output>',
    '<chareh-output type="error" message="Third error in helper">Error: Third error in helper</chareh-output>',
  ].join("\n\n") }],
};
