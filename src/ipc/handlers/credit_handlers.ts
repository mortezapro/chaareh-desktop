import { registerProductHandlers } from "./product_handlers";
import { creditContracts } from "../types/credits";
import { createTypedHandler } from "./base";
import {
  creditFunding,
  creditJSON,
  openCreditPayment,
  setCreditFunding,
  openTeamManagement,
} from "../services/credit_billing";

export function registerCreditHandlers() {
  registerProductHandlers();
  createTypedHandler(creditContracts.manageTeam, async (_event, input) =>
    openTeamManagement(input.teamId),
  );
  createTypedHandler(creditContracts.usageRun, async (_event, input) =>
    creditContracts.usageRun.output.parse(
      await creditJSON(
        `/billing/usage-runs/${input.runId}${input.teamId ? `?teamId=${encodeURIComponent(input.teamId)}` : ""}`,
      ),
    ),
  );
  createTypedHandler(creditContracts.orders, async () =>
    creditContracts.orders.output.parse(await creditJSON("/billing/orders")),
  );
  createTypedHandler(creditContracts.cancel, async (_event, input) => {
    await creditJSON(
      `/billing/orders/${input.orderId}/cancel`,
      {},
      input.idempotencyKey,
    );
  });
  createTypedHandler(creditContracts.team, async (_event, input) =>
    creditContracts.team.output.parse(
      await creditJSON(`/teams/${input.teamId}`),
    ),
  );
  createTypedHandler(creditContracts.wallets, async () =>
    creditContracts.wallets.output.parse(await creditJSON("/billing/wallets")),
  );
  createTypedHandler(creditContracts.wallet, async (_event, input) =>
    creditContracts.wallet.output.parse(
      await creditJSON(`/billing/wallets/${input.walletId}`),
    ),
  );
  createTypedHandler(creditContracts.teams, async () =>
    creditContracts.teams.output.parse(await creditJSON("/teams")),
  );
  createTypedHandler(creditContracts.offers, async () =>
    creditContracts.offers.output.parse(
      await creditJSON("/billing/credit-offers"),
    ),
  );
  createTypedHandler(
    creditContracts.quote,
    async (_event, { idempotencyKey, ...input }) =>
      creditContracts.quote.output.parse(
        await creditJSON("/billing/credit-quotes", input, idempotencyKey),
      ),
  );
  createTypedHandler(
    creditContracts.order,
    async (_event, { idempotencyKey, ...input }) =>
      creditContracts.order.output.parse(
        await creditJSON("/billing/credit-orders", input, idempotencyKey),
      ),
  );
  createTypedHandler(creditContracts.pay, async (_event, input) =>
    openCreditPayment(input.orderId, input.idempotencyKey),
  );
  createTypedHandler(creditContracts.verify, async (_event, input) =>
    creditContracts.verify.output.parse(
      await creditJSON(
        `/billing/orders/${input.orderId}/verify`,
        {},
        input.idempotencyKey,
      ),
    ),
  );
  createTypedHandler(
    creditContracts.limit,
    async (_event, { walletId, userId, idempotencyKey, ...input }) => {
      await creditJSON(
        `/billing/wallets/${walletId}/member-limits/${userId}`,
        input,
        idempotencyKey,
      );
    },
  );
  createTypedHandler(creditContracts.usage, async (_event, input) =>
    creditContracts.usage.output.parse(
      await creditJSON(
        `/billing/wallets/${input.walletId}/usage${input.before ? `?before=${input.before}` : ""}`,
      ),
    ),
  );
  createTypedHandler(creditContracts.funding, async () => creditFunding());
  createTypedHandler(creditContracts.setFunding, async (_event, input) =>
    setCreditFunding(input),
  );
}
