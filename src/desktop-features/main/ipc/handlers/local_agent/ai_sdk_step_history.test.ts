import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { describe, expect, it } from "vitest";
import { streamText, stepCountIs, tool, type ModelMessage } from "ai";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { z } from "zod";
import { ToolEvidenceStore } from "./tool_evidence";

describe("AI SDK step history contract", () => {
  it("projects compact results onto the wire while checkpointing exact originals", async () => {
    const full =
      "Test run FAILED: 1 failed\n" +
      "verbose output\n".repeat(2000) +
      "\nError: expected 2, received 3\nArtifacts: test-results/error-context.md";
    const seen: string[] = [];
    const store = new ToolEvidenceStore();
    let calls = 0;
    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        seen.push(JSON.stringify(options.prompt));
        calls++;
        return {
          stream: simulateReadableStream<LanguageModelV3StreamPart>({
            chunks: [
              { type: "stream-start", warnings: [] },
              ...(calls === 1
                ? [
                    {
                      type: "tool-call" as const,
                      toolCallId: "check",
                      toolName: "run_tests",
                      input: "{}",
                    },
                  ]
                : []),
              {
                type: "finish",
                finishReason: {
                  unified: calls === 1 ? "tool-calls" : "stop",
                  raw: calls === 1 ? "tool_calls" : "stop",
                },
                usage: {
                  inputTokens: {
                    total: 1,
                    noCache: 1,
                    cacheRead: 0,
                    cacheWrite: 0,
                  },
                  outputTokens: { total: 1, text: 0, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    });
    const result = streamText({
      model,
      messages: [{ role: "user", content: "Check the project" }],
      tools: {
        run_tests: tool({
          inputSchema: z.object({}),
          execute: async () => ({ type: "text", value: full }),
        }),
      },
      stopWhen: stepCountIs(2),
      prepareStep: ({ messages }) => ({ messages: store.project(messages) }),
    });
    await result.consumeStream();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain("Tool output snapshot");
    expect(seen[1].length).toBeLessThan(full.length / 2);
    const response = await result.response;
    expect(JSON.stringify(response.messages)).toContain(
      JSON.stringify(full).slice(1, -1),
    );
  });
  it("preserves the original base and cumulative response tail after prepareStep overrides", async () => {
    const base: ModelMessage[] = [
      { role: "user", content: "Old request" },
      { role: "assistant", content: "Old answer" },
      { role: "user", content: "Current task" },
    ];
    const summary: ModelMessage = {
      role: "assistant",
      content: "Compacted summary",
    };
    let requests = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        requests += 1;
        return {
          stream: simulateReadableStream<LanguageModelV3StreamPart>({
            chunks: [
              { type: "stream-start", warnings: [] },
              {
                type: "tool-call",
                toolCallId: `call-${requests}`,
                toolName: "read_file",
                input: "{}",
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: "tool_calls" },
                usage: {
                  inputTokens: {
                    total: 1,
                    noCache: 1,
                    cacheRead: 0,
                    cacheWrite: 0,
                  },
                  outputTokens: { total: 1, text: 0, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    });
    const seen: ModelMessage[][] = [];
    const result = streamText({
      model,
      messages: base,
      stopWhen: stepCountIs(3),
      tools: {
        read_file: tool({
          inputSchema: z.object({}),
          execute: async () => "file contents",
        }),
      },
      prepareStep: ({ messages }) => {
        seen.push(messages);
        return { messages: [base[2], summary, ...messages.slice(base.length)] };
      },
    });
    await result.consumeStream();
    expect(await result.steps).toHaveLength(3);
    expect(seen).toHaveLength(3);
    for (const [step, messages] of seen.entries()) {
      expect(messages).toHaveLength(base.length + step * 2);
      base.forEach((message, index) => expect(messages[index]).toBe(message));
      expect(messages).not.toContain(summary);
      expect(
        messages.slice(base.length).map((message) => message.role),
      ).toEqual(
        Array.from({ length: step }, () => ["assistant", "tool"]).flat(),
      );
    }
  });
});
