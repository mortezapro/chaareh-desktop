// @vitest-environment node
import { expect, test } from "vitest";
import { StreamCheckpoint } from "./stream_checkpoint";

test("repairs text, reasoning and tool suffixes exactly once", () => {
  const checkpoint = new StreamCheckpoint();
  checkpoint.observe("text.delta", { text: "سلام " });
  checkpoint.observe("reasoning.delta", { text: "reason" });
  checkpoint.observe("tool_call.delta", {
    index: 0,
    callId: "call-1",
    name: "read_file",
    text: '{"path":',
  });
  const message = {
    content: "سلام جهان",
    reasoning_content: "reasoning",
    tool_calls: [
      {
        id: "call-1",
        function: { name: "read_file", arguments: '{"path":"a"}' },
      },
    ],
  };
  expect(checkpoint.reconcile(message)).toEqual([
    { content: "جهان" },
    { reasoning_content: "ing" },
    { tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] },
  ]);
  expect(checkpoint.reconcile(message)).toEqual([]);
  checkpoint.reset();
  expect(checkpoint.reconcile({ content: "next" })).toEqual([
    { content: "next" },
  ]);
});
test("rejects mismatched checkpoints without advancing state or emitting partial corrections", () => {
  const checkpoint = new StreamCheckpoint();
  checkpoint.observe("text.delta", { text: "seen" });
  checkpoint.observe("tool_call.delta", {
    index: 0,
    callId: "known",
    name: "read",
    text: "{}",
  });
  expect(() =>
    checkpoint.reconcile({
      content: "seen tail",
      tool_calls: [
        { id: "other", function: { name: "read", arguments: "{}" } },
      ],
    }),
  ).toThrow("stream_checkpoint_mismatch");
  expect(
    checkpoint.reconcile({
      content: "seen tail",
      tool_calls: [
        { id: "known", function: { name: "read", arguments: "{}" } },
      ],
    }),
  ).toEqual([{ content: " tail" }]);
});
test("restores a completely missing validated tool batch", () => {
  expect(
    new StreamCheckpoint().reconcile({
      tool_calls: [
        { id: "id", function: { name: "write_file", arguments: "{}" } },
      ],
    }),
  ).toEqual([
    {
      tool_calls: [
        {
          index: 0,
          id: "id",
          type: "function",
          function: { name: "write_file", arguments: "{}" },
        },
      ],
    },
  ]);
});
