import type { ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { previewModeAtom } from "@/atoms/appAtoms";
import { isPreviewOpenAtom } from "@/atoms/viewAtoms";
import { integrationProviderSelectionAtom } from "@/atoms/integrationAtoms";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";
import { usePendingIntegrations } from "@/user_input/hooks";
import {
  DATABASE_PROVIDERS,
  type ProjectDatabaseProvider,
} from "@/shared/project_database";
import { useIntegrationContinue } from "@/hooks/useIntegrationContinue";

export function CharehAddIntegration({
  children,
  provider,
  outcome,
}: {
  children: ReactNode;
  provider?: ProjectDatabaseProvider;
  outcome?: "pending" | "skipped" | "completed" | "dismissed";
}) {
  const { t } = useTranslation("home");
  const chatId = useAtomValue(selectedChatIdAtom);
  const pending = usePendingIntegrations().get(chatId ?? -1);
  const setChoice = useSetAtom(integrationProviderSelectionAtom);
  const setPreview = useSetAtom(previewModeAtom);
  const setOpen = useSetAtom(isPreviewOpenAtom);
  const { canSkip, handleSkip, isSubmitting } = useIntegrationContinue();
  if (!pending || (outcome && outcome !== "pending"))
    return (
      <div className="rounded border p-3 text-sm">
        {children || t("projectDatabase.title")}
        {outcome === "completed" && provider ? ": " + provider : ""}
      </div>
    );
  return (
    <div
      className="space-y-3 rounded border p-3"
      data-testid="database-provider-picker"
    >
      <p>{t("projectDatabase.title")}</p>
      <div className="flex flex-wrap gap-2">
        {DATABASE_PROVIDERS.filter(
          (value) => !provider || provider === value,
        ).map((value) => (
          <Button
            key={value}
            onClick={() => {
              setChoice((previous) =>
                new Map(previous).set(pending.requestId, value),
              );
              setPreview("configure");
              setOpen(true);
            }}
          >
            {t(`projectDatabase.${value}`)}
          </Button>
        ))}
      </div>
      {canSkip && (
        <Button variant="ghost" disabled={isSubmitting} onClick={handleSkip}>
          {t("integrations.databaseSetup.skip")}
        </Button>
      )}
    </div>
  );
}
