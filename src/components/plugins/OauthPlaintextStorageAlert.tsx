import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useTranslation } from "react-i18next";

export function OauthPlaintextStorageAlert() {
  const { t } = useTranslation("home");
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("pages.plugins.plaintextTitle")}</AlertTitle>
      <AlertDescription>
        {t("pages.plugins.plaintextDescription")}
      </AlertDescription>
    </Alert>
  );
}
