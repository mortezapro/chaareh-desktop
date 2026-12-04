import { charehError, charehErrorKind } from "@/errors/chareh_error";
export function getcharehEngineBaseUrl(): string {
  const endpoint = process.env.chareh_ENGINE_URL?.trim();
  if (!endpoint)
    throw new charehError(
      "The legacy hosted engine is unavailable. Select Chareh AI or configure your own model provider.",
      charehErrorKind.Precondition,
    );
  return endpoint;
}
