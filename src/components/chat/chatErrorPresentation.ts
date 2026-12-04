import faErrors from "@/i18n/locales/fa/errors.json";

export function localizedErrorText(error: string): string {
  if (
    /missing_usage|usage_unknown|missing.*usage|missing_finish_reason|interrupted_stream/i.test(
      error,
    )
  )
    return "پاسخ سرویس هوش مصنوعی به‌طور کامل تأیید نشد. برای جلوگیری از اجرای تکراری، درخواست خودکار تکرار نشد. می‌توانید ادامه درخواست را انتخاب کنید.";
  if (/execution_cancelled/i.test(error)) return faErrors.chat.cancelled;
  if (/provider_timeout/i.test(error)) return faErrors.chat.network;
  const { category, text } = chatErrorPresentation(error);
  if (category === "contextLimit") {
    const sample = text.slice(0, 16_384);
    const requested = sample.match(/"n_prompt_tokens"\s*:\s*(\d+)/)?.[1];
    const capacity = sample.match(/"n_ctx"\s*:\s*(\d+)/)?.[1];
    const counts = sample.match(
      /request\s*\((\d+)\s+tokens\)\s+exceeds\s+the\s+available\s+context\s+size\s*\((\d+)\s+tokens\)/i,
    );
    const requestTokens = Number(requested ?? counts?.[1]);
    const capacityTokens = Number(capacity ?? counts?.[2]);
    if (
      Number.isSafeInteger(requestTokens) &&
      requestTokens > 0 &&
      Number.isSafeInteger(capacityTokens) &&
      capacityTokens > 0
    ) {
      const format = new Intl.NumberFormat("fa-IR");
      return faErrors.chat.contextLimitWithCounts
        .replace("{{requested}}", format.format(requestTokens))
        .replace("{{capacity}}", format.format(capacityTokens));
    }
  }
  return category === "passthrough" ? text : faErrors.chat[category];
}

export type ChatErrorCategory =
  | "generic"
  | "network"
  | "auth"
  | "rateLimit"
  | "providerQuota"
  | "modelUnavailable"
  | "contextLimit"
  | "cancelled"
  | "internal"
  | "passthrough";

export function chatErrorPresentation(error: string): {
  category: ChatErrorCategory;
  text: string;
} {
  // This is a presentation classifier, not a sanitizer. Diagnostics already
  // delivered to the renderer remain available verbatim in a disclosure.
  const text = error
    .replace(
      /^(?:Error:\s*)?(?:Sorry, there was an error (?:processing your request|applying the AI's changes):\s*)?(?:Error:\s*)?/i,
      "",
    )
    .trim();
  const sample = text.slice(0, 16_384);
  if (
    /^[\s"'([]*[\u0621-\u063a\u0641-\u064a\u067e\u0686\u0698\u06af\u06a9\u06cc]/u.test(
      sample,
    ) &&
    !/[A-Za-z]/.test(sample)
  )
    return { category: "passthrough", text };
  const patterns: [ChatErrorCategory, RegExp][] = [
    [
      "contextLimit",
      /exceed_context_size_error|context_length_exceeded|context.{0,50}(?:length|window|limit|size)|too many tokens|maximum.{0,30}tokens|prompt.{0,30}too long|request too large|payload too large/i,
    ],
    [
      "auth",
      /\b(?:401|403)\b|unauthorized|unauthenticated|invalid.{0,30}(?:api.?key|authentication|access.?token)|incorrect api key|expired.{0,20}token|sign.?in required|login required/i,
    ],
    [
      "providerQuota",
      /insufficient_quota|insufficient.{0,20}(?:credit|balance)|billing.{0,20}(?:limit|exceed)/i,
    ],
    [
      "rateLimit",
      /\b429\b|rate.?limit|too many requests|resource.{0,20}exhausted/i,
    ],
    [
      "network",
      /fetch failed|failed to fetch|\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b|network error|socket hang up|timed?\s*out|timeout|connection.{0,30}(?:closed|reset|refused)/i,
    ],
    [
      "internal",
      /\b(?:ReferenceError|TypeError)\b|\b[A-Za-z_$][\w$]* is not defined\b/i,
    ],
    [
      "modelUnavailable",
      /model.{0,50}(?:not found|not exist|unavailable|not supported)|no.{0,20}model.{0,20}available/i,
    ],
    ["cancelled", /\bAbortError\b|request.{0,20}cancel|\baborted\b/i],
  ];
  for (const [category, pattern] of patterns)
    if (pattern.test(sample)) return { category, text };
  return { category: "generic", text };
}
