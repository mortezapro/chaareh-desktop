export const MANAGED_PROVIDER_ID = "chareh-managed";
export const MANAGED_ADVANCED_MODEL_ID = "chareh/ai";
export const MANAGED_FAST_MODEL_ID = "chareh/ai-fast";

export function isManagedModelId(id: string): boolean {
  return id === MANAGED_ADVANCED_MODEL_ID || id === MANAGED_FAST_MODEL_ID;
}
