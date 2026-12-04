import log from "electron-log";
import { codexSubscriptionContracts } from "@/ipc/types/codex_subscription";
import { createLoggedTypedHandler } from "./base";
import { codexSubscriptionService } from "../services/codex_subscription/codex_subscription_service";

const handle = createLoggedTypedHandler(log.scope("codex_subscription"));

export function registerCodexSubscriptionHandlers(): void {
  handle(codexSubscriptionContracts.getStatus, () =>
    codexSubscriptionService.getStatus(),
  );
  handle(codexSubscriptionContracts.startLogin, () =>
    codexSubscriptionService.startLogin(),
  );
  handle(codexSubscriptionContracts.cancelLogin, (_event, { loginId }) =>
    codexSubscriptionService.cancelLogin(loginId),
  );
  handle(codexSubscriptionContracts.logout, () =>
    codexSubscriptionService.logout(),
  );
  handle(codexSubscriptionContracts.listModels, () =>
    codexSubscriptionService.listModels(),
  );
  handle(codexSubscriptionContracts.getRateLimits, () =>
    codexSubscriptionService.getRateLimits(),
  );
}
