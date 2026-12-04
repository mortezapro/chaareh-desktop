export const OPENROUTER_APP_REFERER = "https://www.chaareh.com";
// Fetch requires HTTP header values to be ByteStrings. Keep this attribution
// ASCII-only so requests do not fail before they reach OpenRouter.
export const OPENROUTER_APP_TITLE = "Chareh";
export const OPENROUTER_APP_CATEGORIES = "native-app-builder,programming-app";

export function getOpenRouterAppAttributionHeaders(): Record<string, string> {
  return {
    "HTTP-Referer": OPENROUTER_APP_REFERER,
    "X-OpenRouter-Title": OPENROUTER_APP_TITLE,
    "X-OpenRouter-Categories": OPENROUTER_APP_CATEGORIES,
  };
}
