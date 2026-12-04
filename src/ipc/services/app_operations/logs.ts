import { miscContracts } from "@/ipc/types/misc";
import { addLog } from "@/lib/log_store";
import { appRuntimeService } from "@/ipc/services/app_runtime_service";
import type { AppContractHandler } from "./handler_types";

export const handleAddLog: AppContractHandler<
  typeof miscContracts.addLog
> = async (_, entry) => {
  addLog(entry);
};

export const handleClearLogs: AppContractHandler<
  typeof miscContracts.clearLogs
> = async (_, { appId }) => {
  appRuntimeService.clearRuntimeLogs(appId);
};
