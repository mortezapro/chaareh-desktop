/**
 * Projects Codex App Server failures into safe, user-facing Persian text.
 * Detailed provider diagnostics remain in the main-process log.
 */
export function getCodexSubscriptionUserFacingError(_error: unknown): string {
  return "در ارتباط با دستیار هوشمند خطایی رخ داد. لطفاً دوباره تلاش کنید.";
}
