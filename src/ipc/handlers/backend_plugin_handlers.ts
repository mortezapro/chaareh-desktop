import { backendPluginContracts } from "../types/backend_plugin";
import {
  connectBackendPlugin,
  disconnectBackendPlugin,
  executeBackendPluginAction,
  executeBackendPluginMcpTool,
  getBackendPluginCapabilities,
  getBackendPluginCatalog,
  getBackendPluginDetail,
  getBackendPluginMcpTools,
  getBackendPluginResource,
  getBackendPluginSettings,
  getBackendPluginStatus,
  refreshBackendPlugin,
  setBackendPluginEnabled,
  testBackendPluginSettings,
  updateBackendPluginSettings,
} from "../shared/backend_plugin_client";
import { createTypedHandler } from "./base";

export function registerBackendPluginHandlers() {
  createTypedHandler(backendPluginContracts.listCatalog, async () => {
    return getBackendPluginCatalog();
  });

  createTypedHandler(backendPluginContracts.getDetail, async (_event, slug) => {
    return getBackendPluginDetail(slug);
  });

  createTypedHandler(backendPluginContracts.getStatus, async (_event, slug) => {
    return getBackendPluginStatus(slug);
  });

  createTypedHandler(
    backendPluginContracts.getCapabilities,
    async (_event, slug) => {
      return getBackendPluginCapabilities(slug);
    },
  );

  createTypedHandler(
    backendPluginContracts.getSettings,
    async (_event, slug) => {
      return getBackendPluginSettings(slug);
    },
  );

  createTypedHandler(
    backendPluginContracts.updateSettings,
    async (_event, { slug, settings }) => {
      return updateBackendPluginSettings(slug, settings);
    },
  );

  createTypedHandler(
    backendPluginContracts.testSettings,
    async (_event, { slug }) => {
      return testBackendPluginSettings(slug);
    },
  );

  createTypedHandler(backendPluginContracts.enable, async (_event, slug) => {
    return setBackendPluginEnabled(slug, true);
  });

  createTypedHandler(backendPluginContracts.disable, async (_event, slug) => {
    return setBackendPluginEnabled(slug, false);
  });

  createTypedHandler(
    backendPluginContracts.connect,
    async (_event, { slug, input }) => {
      return connectBackendPlugin(slug, input);
    },
  );

  createTypedHandler(
    backendPluginContracts.disconnect,
    async (_event, slug) => {
      return disconnectBackendPlugin(slug);
    },
  );

  createTypedHandler(backendPluginContracts.refresh, async (_event, slug) => {
    return refreshBackendPlugin(slug);
  });

  createTypedHandler(
    backendPluginContracts.getResource,
    async (_event, { slug, resource, query }) => {
      return getBackendPluginResource(slug, resource, query);
    },
  );

  createTypedHandler(
    backendPluginContracts.executeAction,
    async (_event, { slug, action, input, consentGranted }) => {
      return executeBackendPluginAction(slug, action, input, consentGranted);
    },
  );

  createTypedHandler(
    backendPluginContracts.listMcpTools,
    async (_event, slug) => {
      return getBackendPluginMcpTools(slug);
    },
  );

  createTypedHandler(
    backendPluginContracts.executeMcpTool,
    async (_event, { tool, input }) => {
      return executeBackendPluginMcpTool(tool, input);
    },
  );
}
