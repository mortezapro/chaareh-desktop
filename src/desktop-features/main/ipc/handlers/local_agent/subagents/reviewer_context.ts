import type { ModelMessage } from "ai";
import type { ModelSelection } from "@/lib/schemas";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { getContextWindow } from "@/ipc/utils/token_utils";
import { getLmStudioBaseUrl } from "@/ipc/utils/lm_studio_utils";
import { systemPrompt } from "./subagent_policy";

export function reviewOutputBudget(
  input: string,
  contextWindow: number,
): number {
  const outputTokens = Math.min(
    4096,
    Math.max(512, Math.floor(contextWindow / 4)),
  );
  // UTF-8 bytes are conservative for mixed code/Persian evidence. Leave room
  // for chat formatting and the output instead of silently truncating a diff.
  const inputTokens = Math.ceil(Buffer.byteLength(input, "utf8") / 3) + 256;
  if (inputTokens + outputTokens > contextWindow) {
    throw new charehError(
      `حجم تغییرات برای ظرفیت مدل جاری زیاد است (${new Intl.NumberFormat("fa-IR").format(contextWindow)} توکن). ظرفیت متن مدل را افزایش دهید یا تغییرات کمتری را بررسی کنید.`,
      charehErrorKind.Precondition,
    );
  }
  return outputTokens;
}

export async function getReviewerOutputBudget(
  selection: ModelSelection,
  history: ModelMessage[],
  signal: AbortSignal,
): Promise<number> {
  let contextWindow = await getContextWindow(selection);
  if (selection.provider === "lmstudio") {
    contextWindow = 8192;
    try {
      const response = await fetch(`${getLmStudioBaseUrl()}/api/v0/models`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      });
      if (response.ok) {
        const result = await response.json();
        const loaded = result.data?.find(
          (model: { id: string }) => model.id === selection.name,
        )?.loaded_context_length;
        if (Number.isSafeInteger(loaded) && loaded > 0) contextWindow = loaded;
      }
    } catch {
      signal.throwIfAborted();
      // A conservative budget still allows small reviews when discovery fails.
    }
  }
  return reviewOutputBudget(
    systemPrompt("reviewer") + JSON.stringify(history),
    contextWindow,
  );
}
