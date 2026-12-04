import log from "electron-log";
import { claudeSubscriptionContracts } from "@/ipc/types/claude_subscription";
import { createLoggedTypedHandler } from "./base";
import { claudeSubscriptionService } from "../services/claude_subscription/claude_subscription_service";

const handle = createLoggedTypedHandler(log.scope("claude_subscription"));

export function registerClaudeSubscriptionHandlers(): void {
  handle(claudeSubscriptionContracts.getStatus, () =>
    claudeSubscriptionService.getStatus(),
  );
  handle(claudeSubscriptionContracts.startLogin, () =>
    claudeSubscriptionService.startLogin(),
  );
  handle(claudeSubscriptionContracts.logout, () =>
    claudeSubscriptionService.logout(),
  );
  handle(claudeSubscriptionContracts.listModels, () =>
    claudeSubscriptionService.listModels(),
  );
}
