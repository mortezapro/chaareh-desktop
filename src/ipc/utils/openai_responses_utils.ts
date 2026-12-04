export function usesOpenAIResponsesApi(model: {
  provider: string;
  name: string;
}): boolean {
  return model.provider === "openai";
}
