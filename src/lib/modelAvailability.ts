import type { LanguageModelProvider } from "@/ipc/types";

export const isFreeOpenRouterModelName = (apiName: string) =>
  apiName.endsWith(":free") || apiName.endsWith("/free");

/** Configuration eligibility, not a paid inference/credential health probe. */
export function canUseCatalogProvider({
  provider,
  configured,
  proEnabled,
  loading,
}: {
  provider: LanguageModelProvider | undefined;
  configured: boolean;
  proEnabled: boolean;
  loading: boolean;
}): boolean {
  if (loading || !provider || provider.type === "local") return false;
  if (provider.type === "custom") {
    return Boolean(provider.apiBaseUrl?.trim()) && configured;
  }
  return configured || (proEnabled && provider.gatewayPrefix != null);
}
