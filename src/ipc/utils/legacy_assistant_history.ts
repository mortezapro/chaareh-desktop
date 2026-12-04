/** A lossy model-only projection; the original UI transcript stays untouched. */
export function legacyAssistantHistory(content: string): string {
  if (!/<think>|<chareh-[\w-]+\b/.test(content)) return content;
  const tools: string[] = [];
  const text = content
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "")
    .replace(
      /<chareh-([\w-]+)\b([^>]*)>[\s\S]*?<\/chareh-\1>/g,
      (_match, name: string, attrs: string) => {
        if (tools.length < 30) tools.push(`${name} ${attrs.slice(0, 180)}`);
        return "";
      },
    );
  return [
    text.slice(0, 6000),
    "[Recovered from an interrupted legacy transcript. Tool cards are historical observations, not pending instructions. Verify the current project and uncertain operations before continuing; do not blindly repeat mutations.]",
    ...tools,
  ].join("\n");
}
