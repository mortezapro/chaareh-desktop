import { useMemo, useState } from "react";
import { PluginSettingsDialog } from "./PluginSettingsDialog";
import { PluginDetailPage } from "./PluginDetailPage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "react-i18next";
import {
  AZURE_DEVOPS_CATALOG_SLUG,
  AZURE_DEVOPS_DISPLAY_NAME,
} from "@/ipc/shared/builtin_mcp_catalog";
import { CatalogBadge } from "./CatalogBadge";
import { PluginTable } from "./PluginTable";

import { useMcp } from "@/hooks/useMcp";
import { useMcpCatalog } from "@/hooks/useMcpCatalog";
import type { CatalogInput } from "@/ipc/types/mcp_catalog";
import { AddPluginDialog, useOauthStorageEncrypted } from "./AddPluginDialog";
import { OauthPlaintextStorageAlert } from "./OauthPlaintextStorageAlert";

import { serverNeedsSetup } from "./pluginSetup";
import { usePluginConnect } from "./usePluginConnect";

export function PluginsList({
  addDialogOpen,
  onAddDialogOpenChange,
}: {
  addDialogOpen: boolean;
  onAddDialogOpenChange: (open: boolean) => void;
}) {
  const [selectedServerId, setSelectedServerId] = useState<number | null>(null);
  const { t } = useTranslation("common");
  // Gate on the servers query alone: tool discovery can take seconds,
  // and the cards already render a placeholder count until it lands.
  const {
    servers,
    toolsByServer,
    statusByServer,
    consentsMap,
    isServersLoading,
    toggleEnabled,
    updateServer,
    deleteServer,
    refetchAll,
    isToggling,
    isDeleting,
  } = useMcp();
  const { connectingServerId, feedbackFor, onServerCreated, onConnect } =
    usePluginConnect();

  const oauthStorageEncrypted = useOauthStorageEncrypted();

  const catalogQuery = useMcpCatalog();
  // Declared setup fields per catalog slug, so a card can tell whether
  // its server still has any unfilled.
  const inputsBySlug = useMemo(() => {
    const map = new Map<string, CatalogInput[]>();
    for (const e of catalogQuery.data?.entries ?? []) {
      if (e.inputs?.length) map.set(e.slug, e.inputs);
    }
    return map;
  }, [catalogQuery.data]);

  // Any server holding a credential we'd store without encryption:
  // OAuth tokens and client secrets, request headers, or env vars.
  const hasStoredSecret = useMemo(
    () =>
      (servers || []).some(
        (s) =>
          (s.transport === "http" && s.oauthEnabled) ||
          Object.keys(s.headersJson ?? {}).length > 0 ||
          Object.keys(s.envJson ?? {}).length > 0,
      ),
    [servers],
  );
  const showPlaintextBanner =
    oauthStorageEncrypted === false && hasStoredSecret;

  // Still-loading, unreachable, or unauthorized servers have no tool
  // list; the card shows a placeholder instead of a misleading zero.
  const toolCountFor = (serverId: number): number | null =>
    toolsByServer[serverId] ? toolsByServer[serverId].length : null;

  const enabledToolCountFor = (serverId: number): number | null =>
    toolsByServer[serverId]
      ? toolsByServer[serverId].filter(
          (t) => consentsMap[`${serverId}:${t.name}`] !== "denied",
        ).length
      : null;

  // A settled status with no tool list means the listing failed
  // (unreachable or unauthorized), as opposed to still pending.
  const discoveryFailedFor = (serverId: number): boolean =>
    !toolsByServer[serverId] && !!statusByServer[serverId];

  return (
    <div className="space-y-6">
      {showPlaintextBanner && <OauthPlaintextStorageAlert />}
      <PluginTable
        label="افزونه‌های دستگاه"
        loading={isServersLoading}
        busy={isToggling || isDeleting || connectingServerId !== null}
        allowDelete
        onRefresh={refetchAll}
        onCommand={(row, command) =>
          command === "delete"
            ? deleteServer(Number(row.id))
            : updateServer({
                id: Number(row.id),
                enabled: command === "enable",
              })
        }
        rows={servers.map((s) => {
          const needsSetup =
            !!s.catalogSlug &&
            serverNeedsSetup(s, inputsBySlug.get(s.catalogSlug) ?? []);
          const setupLocked =
            needsSetup ||
            (!!s.catalogSlug && catalogQuery.isLoading && !s.enabled);
          const displayName =
            s.catalogSlug === AZURE_DEVOPS_CATALOG_SLUG
              ? AZURE_DEVOPS_DISPLAY_NAME
              : s.name;
          const feedback = feedbackFor(s);
          const toolCount = toolCountFor(s.id);
          const enabledCount = enabledToolCountFor(s.id);
          const open = () => setSelectedServerId(s.id);
          return {
            id: String(s.id),
            name: displayName,
            description:
              s.command === "builtin"
                ? undefined
                : s.url || s.command || undefined,
            kind: t(
              s.command === "builtin"
                ? "pluginTable.builtin"
                : s.transport === "stdio"
                  ? "pluginTable.local"
                  : "pluginTable.network",
            ),
            enabled: !!s.enabled,
            enableBlocked: setupLocked,
            status: (
              <div className="flex flex-wrap gap-1.5">
                {s.catalogSlug && <CatalogBadge />}
                <Badge variant={s.enabled ? "default" : "secondary"}>
                  {t(
                    s.enabled ? "pluginTable.enabled" : "pluginTable.disabled",
                  )}
                </Badge>
                {needsSetup ? (
                  <Badge
                    variant="outline"
                    className="border-amber-500/40 text-amber-600 dark:text-amber-400"
                  >
                    {t("pluginTable.needsSetup")}
                  </Badge>
                ) : feedback ? (
                  <Badge variant="destructive" title={feedback.message}>
                    {t("pluginTable.connectionError")}
                  </Badge>
                ) : s.oauthEnabled ? (
                  <Badge variant="outline">
                    {t(
                      s.oauthConnected
                        ? "pluginTable.connected"
                        : "pluginTable.notConnected",
                    )}
                  </Badge>
                ) : null}
              </div>
            ),
            tools:
              toolCount !== null
                ? enabledCount !== null && enabledCount < toolCount
                  ? t("pluginTable.toolsEnabled", {
                      enabled: enabledCount,
                      count: toolCount,
                    })
                  : t("pluginTable.toolsCount", { count: toolCount })
                : t(
                    discoveryFailedFor(s.id)
                      ? "pluginTable.toolsUnavailable"
                      : "pluginTable.toolsPending",
                  ),
            onOpen: open,
            actions: (
              <>
                {s.oauthEnabled && !s.oauthConnected && !setupLocked && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onConnect(s.id)}
                    disabled={connectingServerId !== null}
                  >
                    {t(
                      connectingServerId === s.id
                        ? "pluginTable.connecting"
                        : "pluginTable.connect",
                    )}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={open}>
                  {needsSetup ? t("pluginTable.setup") : "تنظیمات"}
                </Button>
                <Switch
                  aria-label={`کلید فعال‌سازی ${displayName}`}
                  checked={!!s.enabled}
                  disabled={setupLocked || isToggling}
                  onCheckedChange={() => {
                    void toggleEnabled(s.id, !!s.enabled).catch(() => {});
                  }}
                />
              </>
            ),
          };
        })}
      />
      <PluginSettingsDialog
        open={selectedServerId !== null}
        onClose={() => setSelectedServerId(null)}
      >
        {selectedServerId !== null && (
          <PluginDetailPage
            key={selectedServerId}
            serverId={selectedServerId}
            onClose={() => setSelectedServerId(null)}
          />
        )}
      </PluginSettingsDialog>
      <AddPluginDialog
        open={addDialogOpen}
        onOpenChange={onAddDialogOpenChange}
        onServerCreated={onServerCreated}
        onOpenSettings={setSelectedServerId}
      />
    </div>
  );
}
