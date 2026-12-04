type Tool = { id: string; name: string; arguments: string };
type Message = {
  content?: string;
  reasoning_content?: string;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
};

/** Tracks only this provider step. Repairs missing suffixes, never replays an
 * already emitted prefix or executes tools. Validate everything before emitting. */
export class StreamCheckpoint {
  private text = "";
  private reasoning = "";
  private tools = new Map<number, Tool>();

  reset() {
    this.text = "";
    this.reasoning = "";
    this.tools.clear();
  }

  observe(
    type: string,
    data: { text?: string; index?: number; callId?: string; name?: string },
  ) {
    if (type === "text.delta") this.text += data.text ?? "";
    if (type === "reasoning.delta") this.reasoning += data.text ?? "";
    if (type === "tool_call.delta") {
      const index = data.index ?? 0;
      const previous = this.tools.get(index) ?? {
        id: "",
        name: "",
        arguments: "",
      };
      this.tools.set(index, {
        id: previous.id + (data.callId ?? ""),
        name: previous.name + (data.name ?? ""),
        arguments: previous.arguments + (data.text ?? ""),
      });
    }
  }

  reconcile(message: Message): Record<string, unknown>[] {
    const suffix = (full: string, prefix: string) => {
      if (!full.startsWith(prefix))
        throw new Error("stream_checkpoint_mismatch");
      return full.slice(prefix.length);
    };
    const chunks: Record<string, unknown>[] = [];
    const text = suffix(message.content ?? "", this.text);
    const reasoning = suffix(message.reasoning_content ?? "", this.reasoning);
    if (text) chunks.push({ content: text });
    if (reasoning) chunks.push({ reasoning_content: reasoning });
    const calls = message.tool_calls ?? [];
    for (const index of this.tools.keys()) {
      if (index >= calls.length) throw new Error("stream_checkpoint_mismatch");
    }
    calls.forEach((call, index) => {
      const previous = this.tools.get(index) ?? {
        id: "",
        name: "",
        arguments: "",
      };
      const id = suffix(call.id, previous.id);
      const name = suffix(call.function.name, previous.name);
      const args = suffix(call.function.arguments, previous.arguments);
      if (id || name || args)
        chunks.push({
          tool_calls: [
            {
              index,
              ...(id ? { id, type: "function" } : {}),
              function: { ...(name ? { name } : {}), arguments: args },
            },
          ],
        });
    });
    this.text = message.content ?? "";
    this.reasoning = message.reasoning_content ?? "";
    calls.forEach((call, index) =>
      this.tools.set(index, {
        id: call.id,
        name: call.function.name,
        arguments: call.function.arguments,
      }),
    );
    return chunks;
  }
}
