import { useEffect, useState, type ReactNode } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { ProviderSettingsGrid } from "@/components/ProviderSettings";
import ConfirmationDialog from "@/components/ConfirmationDialog";
import { ipc } from "@/ipc/types";
import { showSuccess, showError } from "@/lib/toast";
import { TelemetrySwitch } from "@/components/TelemetrySwitch";
import { TrainingDataConsentSwitch } from "@/components/TrainingDataConsentSwitch";
import { MaxToolCallStepsSelector } from "@/components/MaxToolCallStepsSelector";
import { useSettings } from "@/hooks/useSettings";
import { useAppVersion } from "@/hooks/useAppVersion";
import { BackButton } from "@/components/ui/back-button";
import { GitHubIntegration } from "@/components/GitHubIntegration";
import { VercelIntegration } from "@/components/VercelIntegration";
import { CustomAppsFolderSelector } from "@/components/CustomAppsFolderSelector";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AppBlueprintSwitch } from "@/components/AppBlueprintSwitch";
import { TestingForNewAppsSwitch } from "@/components/TestingForNewAppsSwitch";
import { AutoExpandPreviewSwitch } from "@/components/AutoExpandPreviewSwitch";
import { KeepPreviewsRunningSwitch } from "@/components/KeepPreviewsRunningSwitch";
import { ChatEventNotificationSwitch } from "@/components/ChatEventNotificationSwitch";
import { AutoUpdateSwitch } from "@/components/AutoUpdateSwitch";
import { RuntimeModeSelector } from "@/components/RuntimeModeSelector";
import { NodePathSelector } from "@/components/NodePathSelector";
import { AgentToolsSettings } from "@/components/settings/AgentToolsSettings";
import { LanguageSelector } from "@/components/LanguageSelector";
import { ContextCompactionSwitch } from "@/components/ContextCompactionSwitch";
import { BlockUnsafeNpmPackagesSwitch } from "@/components/BlockUnsafeNpmPackagesSwitch";
import { MultiWindowExperimentSwitch } from "@/components/MultiWindowExperimentSwitch";
import { TestRunInPreviewSwitch } from "@/components/TestRunInPreviewSwitch";
import { AutoApproveSqlSwitch } from "@/components/AutoApproveSqlSwitch";
import { AutoApproveMcpSwitch } from "@/components/AutoApproveMcpSwitch";
import { useSetAtom } from "jotai";
import { activeSettingsSectionAtom } from "@/atoms/viewAtoms";
import { SECTION_IDS, SETTING_IDS } from "@/lib/settingsSearchIndex";
import { SubagentSettings } from "@/components/settings/SubagentSettings";
import { CodexSubscriptionConnection } from "@/components/settings/CodexSubscriptionConnection";
import { ClaudeSubscriptionConnection } from "@/components/settings/ClaudeSubscriptionConnection";
import { RunTypeScriptForWholeProjectSwitch } from "@/components/RunTypeScriptForWholeProjectSwitch";
import { useTranslation } from "react-i18next";

const hint = "text-[13px] leading-relaxed text-muted-foreground";

/**
 * A single settings group: a sticky label + description in the left rail and its
 * controls in the right column. Sections are separated by a hairline rule rather
 * than boxed cards, so the surface stays flat — no elevation shadows.
 */
function SettingsSection({
  id,
  title,
  description,
  tone = "default",
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  tone?: "default" | "danger";
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn(
        "grid grid-cols-1 gap-x-12 gap-y-5 border-t py-8 first:border-t-0 first:pt-0 md:grid-cols-[minmax(150px,190px)_1fr]",
        "scroll-mt-20",
        tone === "danger" ? "border-destructive/20" : "border-border/60",
      )}
    >
      <div className="self-start md:sticky md:top-6">
        <h2
          className={cn(
            "text-[15px] font-semibold tracking-tight",
            tone === "danger" ? "text-destructive" : "text-foreground",
          )}
        >
          {title}
        </h2>
        {description && <p className={cn("mt-1.5", hint)}>{description}</p>}
      </div>
      <div className="min-w-0 space-y-6">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const { t } = useTranslation("settings");
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const appVersion = useAppVersion();
  const { settings, updateSettings } = useSettings();
  const setActiveSettingsSection = useSetAtom(activeSettingsSectionAtom);

  useEffect(() => {
    setActiveSettingsSection(SECTION_IDS.general);
  }, [setActiveSettingsSection]);

  const handleResetEverything = async () => {
    setIsResetting(true);
    try {
      await ipc.system.resetAll();
      showSuccess(t("page.resetSuccess"));
    } catch (error) {
      console.error("Error resetting:", error);
      showError(
        error instanceof Error ? error.message : t("page.unknownError"),
      );
    } finally {
      setIsResetting(false);
      setIsResetDialogOpen(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-8 md:px-10">
        <BackButton />

        <header className="mt-1 mb-9">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t("page.title")}
          </h1>
          <p className={cn("mt-1", hint)}>{t("page.description")}</p>
        </header>

        <>
          <div>
            <GeneralSettings appVersion={appVersion} />
            <WorkflowSettings />
            <AISettings />

            <SettingsSection
              id={SECTION_IDS.providers}
              title={t("page.providers")}
              description={t("page.providersDescription")}
            >
              <CodexSubscriptionConnection />
              <ClaudeSubscriptionConnection />
              <ProviderSettingsGrid />
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.telemetry}
              title={t("page.telemetry")}
              description={t("page.telemetryDescription")}
            >
              <div id={SETTING_IDS.telemetry} className="space-y-1.5">
                <TelemetrySwitch />
                <p className={hint}>{t("page.telemetryDetail")}</p>
              </div>

              <TrainingDataConsentSwitch />

              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <span className="font-medium">{t("page.telemetryId")}</span>
                <span className="rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-foreground">
                  {settings ? settings.telemetryUserId : t("page.notAvailable")}
                </span>
              </div>
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.integrations}
              title={t("page.integrations")}
              description={t("page.integrationsDescription")}
            >
              <div id={SETTING_IDS.github}>
                <GitHubIntegration />
              </div>
              <div id={SETTING_IDS.vercel}>
                <VercelIntegration />
              </div>
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.agentPermissions}
              title={t("page.agentPermissions")}
              description={t("page.agentPermissionsDescription")}
            >
              <AgentToolsSettings />
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.advanced}
              title={t("page.advanced")}
              description={t("page.advancedDescription")}
            >
              <div
                id={SETTING_IDS.enableSandboxScriptExecution}
                className="space-y-1.5"
              >
                <div className="flex items-center gap-2">
                  <Switch
                    id="enable-sandbox-script-execution"
                    aria-label={t("page.sandboxExecution")}
                    checked={!!settings?.enableSandboxScriptExecution}
                    onCheckedChange={(checked) => {
                      updateSettings({
                        enableSandboxScriptExecution: checked,
                      });
                    }}
                  />
                  <Label htmlFor="enable-sandbox-script-execution">
                    {t("page.sandboxExecution")}
                  </Label>
                </div>
                <p className={hint}>{t("page.sandboxExecutionDescription")}</p>
              </div>

              <div id={SETTING_IDS.blockUnsafeNpmPackages}>
                <BlockUnsafeNpmPackagesSwitch />
              </div>

              <div id={SETTING_IDS.autoApproveNonSchemaSql}>
                <AutoApproveSqlSwitch />
              </div>
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.experiments}
              title={t("page.experiments")}
              description={t("page.experimentsDescription")}
            >
              <div id={SETTING_IDS.enableMultiWindow}>
                <MultiWindowExperimentSwitch />
              </div>

              <div id={SETTING_IDS.enableTestRunInPreview}>
                <TestRunInPreviewSwitch />
              </div>

              <div id={SETTING_IDS.autoApproveSafeMcpTools}>
                <AutoApproveMcpSwitch />
              </div>

              <div
                id={SETTING_IDS.enableOwnServerDeployment}
                className="space-y-1.5"
              >
                <div className="flex items-center gap-2">
                  <Switch
                    id="enable-own-server-deployment"
                    aria-label={t("page.ownServerDeployment")}
                    checked={!!settings?.enableOwnServerDeployment}
                    onCheckedChange={(checked) => {
                      updateSettings({ enableOwnServerDeployment: checked });
                    }}
                  />
                  <Label htmlFor="enable-own-server-deployment">
                    {t("page.ownServerDeployment")}
                  </Label>
                </div>
                <p className={hint}>
                  {t("page.ownServerDeploymentDescription")}
                </p>
              </div>

              <div id={SETTING_IDS.enableMcpToolSearch} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Switch
                    id="enable-mcp-tool-search"
                    aria-label={t("page.mcpToolSearch")}
                    disabled={!settings?.enableSandboxScriptExecution}
                    checked={
                      !!settings?.enableMcpToolSearch &&
                      !!settings?.enableSandboxScriptExecution
                    }
                    onCheckedChange={(checked) => {
                      updateSettings({
                        enableMcpToolSearch: checked,
                      });
                    }}
                  />
                  <Label htmlFor="enable-mcp-tool-search">
                    {t("page.mcpToolSearch")}
                  </Label>
                </div>
                <p className={hint}>{t("page.mcpToolSearchDescription")}</p>
                {!settings?.enableSandboxScriptExecution && (
                  <p className="text-xs text-amber-700 dark:text-amber-500">
                    {t("page.mcpToolSearchDisabled")}
                  </p>
                )}
              </div>

              <div
                id={SETTING_IDS.enablePnpmMinimumReleaseAgeWarning}
                className="space-y-1.5"
              >
                <div className="flex items-center gap-2">
                  <Switch
                    id="enable-pnpm-minimum-release-age-warning"
                    aria-label={t("page.pnpmWarning")}
                    checked={!!settings?.enablePnpmMinimumReleaseAgeWarning}
                    onCheckedChange={(checked) => {
                      updateSettings({
                        enablePnpmMinimumReleaseAgeWarning: checked,
                      });
                    }}
                  />
                  <Label htmlFor="enable-pnpm-minimum-release-age-warning">
                    {t("page.pnpmWarning")}
                  </Label>
                </div>
                <p className={hint}>{t("page.pnpmWarningDescription")}</p>
              </div>

              <div id={SETTING_IDS.enableCodeExplorer} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Switch
                    id="enable-code-explorer"
                    aria-label={t("page.codeExplorer")}
                    checked={!!settings?.enableCodeExplorer}
                    onCheckedChange={(checked) => {
                      updateSettings({
                        enableCodeExplorer: checked,
                      });
                    }}
                  />
                  <Label htmlFor="enable-code-explorer">
                    {t("page.codeExplorer")}
                  </Label>
                </div>
                <p className={hint}>{t("page.codeExplorerDescription")}</p>
              </div>

              <RunTypeScriptForWholeProjectSwitch />

              <SubagentSettings />
            </SettingsSection>

            <SettingsSection
              id={SECTION_IDS.dangerZone}
              title={t("page.dangerZone")}
              description={t("page.dangerZoneDescription")}
              tone="danger"
            >
              <div
                id={SETTING_IDS.reset}
                className="flex flex-col gap-4 rounded-xl border border-destructive/25 bg-destructive/[0.035] p-4 sm:flex-row sm:items-center sm:justify-between dark:bg-destructive/[0.08]"
              >
                <div>
                  <h3 className="text-sm font-medium text-foreground">
                    {t("page.resetEverything")}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {t("page.resetDescription")}
                  </p>
                </div>
                <Button
                  variant="destructive"
                  onClick={() => setIsResetDialogOpen(true)}
                  disabled={isResetting}
                  className="shrink-0"
                >
                  {isResetting
                    ? t("page.resetting")
                    : t("page.resetEverything")}
                </Button>
              </div>
            </SettingsSection>
          </div>
        </>
      </div>

      <ConfirmationDialog
        isOpen={isResetDialogOpen}
        title={t("page.resetEverything")}
        message={t("page.resetConfirmation")}
        confirmText={
          isResetting ? t("page.resetting") : t("page.resetEverything")
        }
        cancelText={t("page.cancel")}
        confirmDisabled={isResetting}
        onConfirm={handleResetEverything}
        onCancel={() => setIsResetDialogOpen(false)}
      />
    </div>
  );
}

export function GeneralSettings({ appVersion }: { appVersion: string | null }) {
  const { t } = useTranslation("settings");
  const { theme, setTheme } = useTheme();

  return (
    <SettingsSection
      id={SECTION_IDS.general}
      title={t("page.general")}
      description={t("page.generalDescription")}
    >
      <div id={SETTING_IDS.theme} className="flex items-center gap-4">
        <label className="text-sm font-medium text-foreground">
          {t("page.theme")}
        </label>

        <div className="inline-flex rounded-lg border border-border/50 bg-muted/60 p-1">
          {(
            [
              ["system", "page.themeSystem"],
              ["light", "page.themeLight"],
              ["dark", "page.themeDark"],
            ] as const
          ).map(([option, labelKey]) => (
            <button
              key={option}
              onClick={() => setTheme(option)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                theme === option
                  ? "border border-border/70 bg-(--background-lightest) text-foreground"
                  : "border border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      </div>

      <LanguageSelector />

      <div id={SETTING_IDS.autoUpdate} className="space-y-1.5">
        <AutoUpdateSwitch />
        <p className={hint}>{t("page.autoUpdateDescription")}</p>
      </div>

      <div id={SETTING_IDS.runtimeMode}>
        <RuntimeModeSelector />
      </div>
      <div id={SETTING_IDS.nodePath}>
        <NodePathSelector />
      </div>
      <div id={SETTING_IDS.customAppsFolder}>
        <CustomAppsFolderSelector />
      </div>

      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <span className="font-medium">{t("page.appVersion")}</span>
        <span className="rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-foreground">
          {appVersion ? appVersion : "-"}
        </span>
      </div>
    </SettingsSection>
  );
}

export function WorkflowSettings() {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      id={SECTION_IDS.workflow}
      title={t("page.workflow")}
      description={t("page.workflowDescription")}
    >
      <div id={SETTING_IDS.appBlueprint} className="space-y-1.5">
        <AppBlueprintSwitch />
        <p className={hint}>{t("page.appBlueprintDescription")}</p>
      </div>

      <div id={SETTING_IDS.testingForNewApps} className="space-y-1.5">
        <TestingForNewAppsSwitch />
        <p className={hint}>{t("page.testingForNewAppsDescription")}</p>
      </div>

      <div id={SETTING_IDS.autoExpandPreview} className="space-y-1.5">
        <AutoExpandPreviewSwitch />
        <p className={hint}>{t("page.autoExpandPreviewDescription")}</p>
      </div>

      <div id={SETTING_IDS.keepPreviewsRunning} className="space-y-1.5">
        <KeepPreviewsRunningSwitch />
        <p className={hint}>{t("page.keepPreviewsRunningDescription")}</p>
      </div>

      <div id={SETTING_IDS.chatEventNotification} className="space-y-1.5">
        <ChatEventNotificationSwitch />
        <p className={hint}>{t("page.chatEventNotificationDescription")}</p>
      </div>
    </SettingsSection>
  );
}

export function AISettings() {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      id={SECTION_IDS.ai}
      title={t("page.ai")}
      description={t("page.aiDescription")}
    >
      <div id={SETTING_IDS.maxToolCallSteps}>
        <MaxToolCallStepsSelector />
      </div>

      <div id={SETTING_IDS.contextCompaction} className="space-y-1.5">
        <ContextCompactionSwitch />
        <p className={hint}>{t("page.contextCompactionDescription")}</p>
      </div>
    </SettingsSection>
  );
}
