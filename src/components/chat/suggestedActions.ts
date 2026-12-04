import type { SuggestedAction } from "@/lib/schemas";

export function isVisibleSuggestedAction(action: SuggestedAction): boolean {
  return !["keep-going", "write-code-properly", "add-typescript"].includes(
    action.id,
  );
}
