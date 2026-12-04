import { createTypedHandler } from "./base";
import { charehAccountContracts } from "../types/chareh_account";
import {
  accountStatus,
  logoutAccount,
  requestOTP,
  setTrainingConsent,
  trainingConsent,
  verifyOTP,
  startHostedLogin,
} from "@/main/chareh_account_auth";
export function registerCharehAccountHandlers() {
  createTypedHandler(charehAccountContracts.status, async () =>
    accountStatus(),
  );
  createTypedHandler(
    charehAccountContracts.startHostedLogin,
    async (_e, input) => startHostedLogin(input.connection),
  );
  createTypedHandler(charehAccountContracts.requestOTP, async (_e, input) =>
    requestOTP(input.phone),
  );
  createTypedHandler(charehAccountContracts.verifyOTP, async (_e, input) =>
    verifyOTP(input),
  );
  createTypedHandler(charehAccountContracts.logout, async () =>
    logoutAccount(),
  );
  createTypedHandler(charehAccountContracts.trainingConsent, async () =>
    trainingConsent(),
  );
  createTypedHandler(
    charehAccountContracts.setTrainingConsent,
    async (_e, input) => setTrainingConsent(input.enabled, input.version),
  );
}
