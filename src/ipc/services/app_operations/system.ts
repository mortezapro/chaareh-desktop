import { app } from "electron";
import { systemContracts } from "@/ipc/types/system";
import { getEnvVar } from "@/ipc/utils/read_env";
import { appRelaunchRequest } from "@/main/app_relaunch_request";
import { getLanguageModelProviders } from "@/ipc/shared/language_model_helpers";
import type { AppContractHandler, TrustedAppHandler } from "./handler_types";

export const handleRestartchareh: AppContractHandler<
  typeof systemContracts.restartchareh
> = async () => {
  appRelaunchRequest.request();
  app.quit();
};

export const handleGetEnvVars: TrustedAppHandler = async () => {
  const envVars: Record<string, string | undefined> = {};
  const providers = await getLanguageModelProviders();
  for (const provider of providers) {
    if (provider.envVarName) {
      envVars[provider.envVarName] = getEnvVar(provider.envVarName);
    }
  }
  // Azure setup detection needs the resource name in addition to its API key.
  envVars["AZURE_RESOURCE_NAME"] = getEnvVar("AZURE_RESOURCE_NAME");
  return envVars;
};
