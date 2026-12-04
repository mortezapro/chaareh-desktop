import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TRAINING_DATA_CONSENT_VERSION } from "@/lib/trainingData";
import { useSettings } from "@/hooks/useSettings";
import { useTranslation } from "react-i18next";
import { ipc } from "@/ipc/types";
import { useEffect, useState } from "react";

export function TrainingDataConsentSwitch() {
  const { updateSettings } = useSettings();
  const { t } = useTranslation("settings");
  const [enabled, setEnabled] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    void ipc.charehAccount
      .trainingConsent()
      .then((v) => {
        setAvailable(v.available);
        setEnabled(v.enabled);
      })
      .catch(() => setAvailable(false));
  }, []);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Switch
          id="training-data-consent-switch"
          checked={enabled}
          disabled={!available}
          onCheckedChange={(next) =>
            void ipc.charehAccount
              .setTrainingConsent({
                enabled: next,
                version: TRAINING_DATA_CONSENT_VERSION,
              })
              .then((v) => {
                setEnabled(v.enabled);
                updateSettings({
                  trainingDataConsent: v.enabled ? "opted_in" : "opted_out",
                  trainingDataConsentVersion: v.version,
                });
              })
          }
        />
        <Label htmlFor="training-data-consent-switch">
          {t("telemetry.trainingDataEnable")}
        </Label>
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {t("telemetry.trainingDataNotice")}
      </p>
    </div>
  );
}
