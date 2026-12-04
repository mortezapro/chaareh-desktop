import type { IpcMainInvokeEvent } from "electron";
import type { ContractInput, ContractOutput } from "@/ipc/contracts/core";
import type { createLoggedHandler } from "@/ipc/handlers/safe_handle";
import type { registerTrustedIpcHandler } from "@/ipc/handlers/trusted_handle";

/** Request implementations use the same inferred types as createTypedHandler. */
export type AppContractHandler<Contract> = (
  event: IpcMainInvokeEvent,
  input: ContractInput<Contract>,
) => Promise<ContractOutput<Contract>>;

// Preserve the two existing legacy transports, including their error envelopes.
export type LegacyAppHandler = Parameters<
  ReturnType<typeof createLoggedHandler>
>[1];
export type TrustedAppHandler = Parameters<typeof registerTrustedIpcHandler>[1];
