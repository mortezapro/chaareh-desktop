import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { SubagentPersona, SubagentThreadSummary } from "@/ipc/types";
import { ischarehProEnabled } from "@/lib/schemas";
import { readSettings } from "@/main/settings";

export function assertSubagentFollowupAllowed(
  status: SubagentThreadSummary["status"],
): void {
  if (status !== "stopping") return;
  throw new charehError(
    "This sub-agent is still stopping. Wait for its current tool to finish before sending a follow-up.",
    charehErrorKind.Precondition,
  );
}

export function assertPersonaEnabled(
  persona: SubagentPersona,
  implementerEnabledForTurn = false,
): void {
  const settings = readSettings();
  if (persona === "explorer" && !settings.enableExplorerSubagent) {
    throw new charehError(
      "Explorer is disabled in Settings.",
      charehErrorKind.Precondition,
    );
  }
  if (
    persona === "implementer" &&
    !settings.enableImplementerSubagent &&
    !implementerEnabledForTurn
  ) {
    throw new charehError(
      "Implementer is disabled in Settings.",
      charehErrorKind.Precondition,
    );
  }
}

export function assertPro(persona?: SubagentPersona): void {
  if (!ischarehProEnabled(readSettings())) {
    throw new charehError(
      persona
        ? `${persona} sub-agents require چاره Pro.`
        : "Sub-agents require چاره Pro.",
      charehErrorKind.Auth,
    );
  }
}
