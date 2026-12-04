/** Presentation budget only; never use this projection for Git safety checks. */
export function summarizeAgentStatus<
  T extends {
    staged: string[];
    unstaged: string[];
    untracked: string[];
    conflicted: string[];
    truncated: boolean;
  },
>(status: T): T {
  let paths = 30;
  let bytes = 6000;
  let truncated = status.truncated;
  const select = (items: string[]) =>
    items.filter((name) => {
      if (
        /(^|\/)(node_modules|\.git|dist|\.cache|\.next|coverage)(\/|$)/.test(
          name,
        )
      ) {
        truncated = true;
        return false;
      }
      const size = Buffer.byteLength(name, "utf8") + 8;
      if (paths <= 0 || size > bytes) {
        truncated = true;
        return false;
      }
      paths--;
      bytes -= size;
      return true;
    });
  const conflicted = select(status.conflicted);
  const staged = select(status.staged);
  const unstaged = select(status.unstaged);
  const untracked = select(status.untracked);
  return { ...status, conflicted, staged, unstaged, untracked, truncated };
}
