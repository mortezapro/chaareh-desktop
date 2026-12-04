import { apiBaseURL, apiFetch } from "./api_config";
import { app } from "electron";
import log from "electron-log";
import { consentedTrainingToken } from "./chareh_account_auth";
import { TRAINING_DATA_CONSENT_VERSION } from "../lib/trainingData";

const logger = log.scope("chareh_training_data");
const MAX_TEXT_LENGTH = 16_000;

type Settings = {
  telemetryUserId?: string;
  trainingDataConsent?: string;
  trainingDataConsentVersion?: string;
};

function sanitize(value: string): string {
  return value
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
      "[REDACTED]",
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [REDACTED]")
    .replace(
      /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password|token)\s*[:=]\s*[^\s"']{8,}/gi,
      "$1=[REDACTED]",
    )
    .replace(/(?:[A-Za-z]:\\|\/Users\/|\/home\/)[^\s"']+/g, "[LOCAL_PATH]")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

export function recordCharehTrainingInteraction({
  settings,
  prompt,
  response,
  model,
  chatMode,
  outcome,
}: {
  settings: Settings;
  prompt: string;
  response: string;
  model: string;
  chatMode: "build" | "ask";
  outcome: "completed" | "applied";
}) {
  if (
    !settings.telemetryUserId ||
    settings.trainingDataConsent !== "opted_in" ||
    settings.trainingDataConsentVersion !== TRAINING_DATA_CONSENT_VERSION
  )
    return;
  return consentedTrainingToken(TRAINING_DATA_CONSENT_VERSION)
    .then((accessToken) => {
      if (!accessToken) return;
      const sanitizedPrompt = sanitize(prompt);
      const sanitizedResponse = sanitize(response);
      if (!sanitizedPrompt || !sanitizedResponse) return;
      return apiFetch(`${apiBaseURL()}/training-data/interactions`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          interactionId: crypto.randomUUID(),
          clientId: settings.telemetryUserId,
          consentVersion: TRAINING_DATA_CONSENT_VERSION,
          appVersion: app.getVersion(),
          model: model.slice(0, 120),
          chatMode,
          prompt: sanitizedPrompt,
          response: sanitizedResponse,
          outcome,
          createdAt: new Date().toISOString(),
        }),
      });
    })
    .catch(() => logger.debug("Training-data upload skipped or failed"));
}
