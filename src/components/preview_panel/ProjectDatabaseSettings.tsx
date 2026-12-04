import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ipc } from "@/ipc/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  DATABASE_PROVIDERS,
  DATABASE_ENVIRONMENTS,
  type DatabaseConnectionConfig,
  type DatabaseEnvironment,
  type ProjectDatabaseProvider,
} from "@/shared/project_database";
import { queryKeys } from "@/lib/queryKeys";
import { getErrorMessage } from "@/lib/errors";
import { useIntegrationContinue } from "@/hooks/useIntegrationContinue";
import { useAtomValue } from "jotai";
import { integrationProviderSelectionAtom } from "@/atoms/integrationAtoms";

export function ProjectDatabaseSettings({ appId }: { appId: number }) {
  const { t } = useTranslation("home");
  const queryClient = useQueryClient();
  const { pendingIntegration, handleContinue, canContinue, isSubmitting } =
    useIntegrationContinue();
  const choices = useAtomValue(integrationProviderSelectionAtom);
  const [environment, setEnvironment] =
    useState<DatabaseEnvironment>("development");
  const [draft, setDraft] = useState<DatabaseConnectionConfig | null>(null);
  const [feedback, setFeedback] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.database.connections({ appId }),
    queryFn: () => ipc.database.list({ appId }),
  });
  const saved = data?.connections.find(
    (row) => row.environment === environment,
  );
  const preferred =
    (pendingIntegration && choices.get(pendingIntegration.requestId)) ??
    pendingIntegration?.provider ??
    data?.connections[0]?.config.provider ??
    "sqlite";
  const config = draft ??
    saved?.config ?? {
      provider: preferred,
      filename:
        environment === "production"
          ? "/data/app.sqlite"
          : `data/${environment}.sqlite`,
      ...(preferred === "sqlite"
        ? {}
        : {
            host: "localhost",
            port: preferred === "mysql" ? 3306 : 5432,
            database: "",
            username: "",
            tls: false,
          }),
    };
  const set = (values: Partial<DatabaseConnectionConfig>) => {
    setDraft({ ...config, ...values });
    setFeedback("");
  };
  const mutation = useMutation({
    mutationFn: async (action: "test" | "connect" | "disconnect") => {
      if (action === "test") {
        await ipc.database.testConnection({ appId, environment, config });
        return action;
      }
      if (action === "connect")
        await ipc.database.connect({ appId, environment, config });
      else await ipc.database.disconnect({ appId, environment });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.database.connections({ appId }),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.apps.all }),
      ]);
      return action;
    },
    onSuccess: (action) => {
      setFeedback(t(`projectDatabase.${action}Success`));
      if (action !== "test") setDraft(null);
    },
    onError: (error) => setFeedback(getErrorMessage(error)),
  });
  const chooseProvider = (provider: ProjectDatabaseProvider) =>
    setDraft(
      provider === "sqlite"
        ? {
            provider,
            filename:
              environment === "production"
                ? "/data/app.sqlite"
                : `data/${environment}.sqlite`,
          }
        : {
            provider,
            host: "localhost",
            port: provider === "mysql" ? 3306 : 5432,
            database: "",
            username: "",
            tls: false,
          },
    );
  return (
    <Card data-testid="project-database-settings">
      <CardHeader>
        <CardTitle>{t("projectDatabase.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {data?.needsReconnect && (
          <p role="status">{t("projectDatabase.legacy")}</p>
        )}
        {isLoading && <p>{t("projectDatabase.loading")}</p>}
        {error && <p role="alert">{getErrorMessage(error)}</p>}
        <div
          className="flex gap-2"
          aria-label={t("projectDatabase.environment")}
        >
          {DATABASE_ENVIRONMENTS.map((value) => (
            <Button
              key={value}
              variant={environment === value ? "default" : "outline"}
              disabled={mutation.isPending}
              aria-pressed={environment === value}
              onClick={() => {
                setEnvironment(value);
                setDraft(null);
                setFeedback("");
              }}
            >
              {t(`projectDatabase.${value}`)}
            </Button>
          ))}
        </div>
        <div
          className="flex flex-wrap gap-2"
          aria-label={t("projectDatabase.engine")}
        >
          {DATABASE_PROVIDERS.map((provider) => (
            <Button
              key={provider}
              variant={config.provider === provider ? "default" : "outline"}
              aria-pressed={config.provider === provider}
              disabled={mutation.isPending}
              onClick={() => chooseProvider(provider)}
            >
              {t(`projectDatabase.${provider}`)}
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {t(
            config.provider === "sqlite"
              ? "projectDatabase.sqliteHelp"
              : "projectDatabase.networkHelp",
          )}
        </p>
        <div className="grid gap-3">
          {(config.provider === "sqlite"
            ? (["filename"] as const)
            : (["host", "port", "database", "username", "password"] as const)
          ).map((field) => (
            <div key={field} className="space-y-1">
              <Label htmlFor={`database-${appId}-${field}`}>
                {t(`projectDatabase.${field}`)}
              </Label>
              <Input
                id={`database-${appId}-${field}`}
                dir="ltr"
                disabled={mutation.isPending}
                type={
                  field === "password"
                    ? "password"
                    : field === "port"
                      ? "number"
                      : "text"
                }
                value={config[field] ?? ""}
                placeholder={
                  field === "password" && saved?.hasPassword
                    ? t("projectDatabase.passwordSaved")
                    : undefined
                }
                onChange={(event) =>
                  set({
                    [field]:
                      field === "port"
                        ? Number(event.target.value)
                        : event.target.value,
                  })
                }
              />
            </div>
          ))}
          {config.provider !== "sqlite" && (
            <>
              <Button
                type="button"
                variant="outline"
                aria-pressed={Boolean(config.tls)}
                disabled={mutation.isPending}
                onClick={() => set({ tls: !config.tls })}
              >
                {t(
                  config.tls
                    ? "projectDatabase.tlsEnabled"
                    : "projectDatabase.tlsDisabled",
                )}
              </Button>
              {config.tls && (
                <>
                  <Label htmlFor={`database-ca-${appId}`}>
                    {t("projectDatabase.ca")}
                  </Label>
                  <textarea
                    id={`database-ca-${appId}`}
                    dir="ltr"
                    className="rounded border p-2 font-mono text-xs"
                    value={config.ca ?? ""}
                    onChange={(event) => set({ ca: event.target.value })}
                  />
                </>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            data-testid="database-test-connection"
            variant="outline"
            disabled={mutation.isPending || isLoading}
            onClick={() => mutation.mutate("test")}
          >
            {t("projectDatabase.testConnection")}
          </Button>
          <Button
            disabled={mutation.isPending || isLoading}
            onClick={() => mutation.mutate("connect")}
          >
            {t(
              mutation.isPending
                ? "projectDatabase.working"
                : "projectDatabase.connect",
            )}
          </Button>
          {saved && (
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate("disconnect")}
            >
              {t("projectDatabase.disconnect")}
            </Button>
          )}
        </div>
        {feedback && (
          <p data-testid="database-feedback" role="status" className="text-sm">
            {feedback}
          </p>
        )}
        {saved && (
          <DatabaseInspection
            key={`${appId}-${environment}`}
            appId={appId}
            environment={environment}
          />
        )}
        {pendingIntegration && (
          <Button
            disabled={!canContinue || isSubmitting || mutation.isPending}
            onClick={handleContinue}
          >
            {t("projectDatabase.continue")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function DatabaseInspection({
  appId,
  environment,
}: {
  appId: number;
  environment: DatabaseEnvironment;
}) {
  const { t } = useTranslation("home");
  const [showSchema, setShowSchema] = useState(false);
  const [showMigrations, setShowMigrations] = useState(false);
  const schema = useQuery({
    queryKey: ["apps", "database", appId, environment, "schema"],
    queryFn: () => ipc.database.schema({ appId, environment }),
    enabled: showSchema,
  });
  const migrations = useQuery({
    queryKey: ["apps", "database", appId, environment, "migrations"],
    queryFn: () => ipc.database.previewMigrations({ appId, environment }),
    enabled: showMigrations,
  });
  const queryClient = useQueryClient();
  const apply = useMutation({
    mutationFn: (checksum: string) =>
      ipc.database.applyMigration({ appId, environment, checksum }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["apps", "database", appId] }),
  });
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setShowSchema(!showSchema)}>
          {t("projectDatabase.schema")}
        </Button>
        <Button
          variant="outline"
          onClick={() => setShowMigrations(!showMigrations)}
        >
          {t("projectDatabase.migrations")}
        </Button>
      </div>
      {showSchema && (
        <pre
          dir="ltr"
          className="max-h-64 overflow-auto rounded border p-3 text-xs"
        >
          {schema.isLoading
            ? t("projectDatabase.loading")
            : schema.error
              ? getErrorMessage(schema.error)
              : schema.data}
        </pre>
      )}
      {showMigrations && (
        <>
          {migrations.error && (
            <p role="alert">{getErrorMessage(migrations.error)}</p>
          )}
          {migrations.data?.map((migration, index) => (
            <div
              key={migration.checksum}
              className="space-y-2 rounded border p-3"
            >
              <pre dir="ltr" className="max-h-48 overflow-auto text-xs">
                {migration.sql}
              </pre>
              {migration.state === "new" ? (
                <Button
                  disabled={
                    apply.isPending ||
                    migrations.data
                      ?.slice(0, index)
                      .some((item) => item.state !== "applied")
                  }
                  onClick={() => apply.mutate(migration.checksum)}
                >
                  {t("projectDatabase.applyMigration")}
                </Button>
              ) : (
                <p>{t(`projectDatabase.migration_${migration.state}`)}</p>
              )}
            </div>
          ))}
          {migrations.data?.length === 0 && (
            <p>{t("projectDatabase.noMigrations")}</p>
          )}
          {apply.error && <p role="alert">{getErrorMessage(apply.error)}</p>}
        </>
      )}
    </div>
  );
}
