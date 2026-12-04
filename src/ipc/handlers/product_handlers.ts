import { productContracts } from "../types/product";
import { creditJSON } from "../services/credit_billing";
import { createTypedHandler } from "./base";

export function registerProductHandlers() {
  createTypedHandler(productContracts.onboarding, async () =>
    productContracts.onboarding.output.parse(
      await creditJSON("/product/onboarding"),
    ),
  );
  createTypedHandler(productContracts.setOnboarding, async (_event, input) =>
    productContracts.setOnboarding.output.parse(
      await creditJSON("/product/onboarding", input),
    ),
  );
  createTypedHandler(productContracts.feedback, async (_event, input) =>
    productContracts.feedback.output.parse(
      await creditJSON(`/product/runs/${input.runId}/feedback`),
    ),
  );
  createTypedHandler(
    productContracts.saveFeedback,
    async (_event, { runId, idempotencyKey, ...input }) =>
      productContracts.saveFeedback.output.parse(
        await creditJSON(
          `/product/runs/${runId}/feedback`,
          input,
          idempotencyKey,
        ),
      ),
  );
  createTypedHandler(productContracts.notifications, async (_event, input) =>
    productContracts.notifications.output.parse(
      await creditJSON(
        `/product/notifications${input.before ? `?before=${input.before}` : ""}`,
      ),
    ),
  );
  createTypedHandler(productContracts.readNotification, async (_event, input) =>
    productContracts.readNotification.output.parse(
      await creditJSON(`/product/notifications/${input.id}/read`, {}),
    ),
  );
  createTypedHandler(productContracts.serviceStatus, async () =>
    productContracts.serviceStatus.output.parse(
      await creditJSON("/product/status"),
    ),
  );
  createTypedHandler(productContracts.recoveringRuns, async () =>
    productContracts.recoveringRuns.output.parse(
      await creditJSON("/product/recovering-runs"),
    ),
  );
}
