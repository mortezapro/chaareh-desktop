/**
 * Page object for settings functionality.
 * Handles toggles, settings recording, and provider configuration.
 */

import { Page, expect } from "@playwright/test";
import fs from "fs";
import path from "path";

export class Settings {
  constructor(
    public page: Page,
    private userDataDir: string,
    private fakeLlmPort: number,
  ) {}

  async toggleLocalAgentMode() {
    await this.page.getByRole("switch", { name: "Enable Agent v2" }).click();
  }

  async toggleSandboxScriptExecution() {
    await this.page
      .getByRole("switch", {
        name: "اجرای اسکریپت در محیط ایزوله را فعال کنید",
      })
      .click();
  }

  async toggleCloudSandboxExperiment() {
    await this.page
      .getByRole("switch", { name: "Enable Cloud Sandbox" })
      .click();
  }

  async toggleAutoUpdate() {
    await this.page
      .getByRole("switch", { name: "به روز رسانی خودکار برنامه" })
      .click();
  }

  async disableAppBlueprint() {
    await this.page.evaluate(async () => {
      await (window as any).electron.ipcRenderer.invoke("set-user-settings", {
        enableAppBlueprint: false,
      });
    });
  }

  async enableChatEventNotifications() {
    await expect(
      this.page.getByRole("heading", { level: 1, name: "تنظیمات" }),
    ).toBeVisible();

    const label = this.page.getByText("فعال‌سازی اعلان‌ها", { exact: true });

    // Find the switch button that is a sibling to the label by going to the parent container
    const toggleButton = label.locator("xpath=..").getByRole("switch");
    await expect(toggleButton).toBeAttached();

    await toggleButton.scrollIntoViewIfNeeded();

    const ariaChecked = await toggleButton.getAttribute("aria-checked");
    if (ariaChecked !== "true") {
      await label.click();
    }
  }

  async changeRuntimeMode(mode: "host" | "docker" | "cloud") {
    await this.page.getByRole("combobox", { name: "حالت زمان اجرا" }).click();
    await this.page
      .getByRole("option", {
        name:
          mode === "host"
            ? "Local (default)"
            : mode === "docker"
              ? "Docker (experimental)"
              : "Cloud Sandbox (Pro)",
      })
      .click();
  }

  async clickTelemetryAccept() {
    await this.page.getByTestId("telemetry-accept-button").click();
  }

  async clickTelemetryReject() {
    await this.page.getByTestId("telemetry-reject-button").click();
  }

  async clickTelemetryLater() {
    await this.page.getByTestId("telemetry-later-button").click();
  }

  /**
   * Records the current settings state for later comparison.
   * Use with `snapshotSettingsDelta()` to snapshot only what changed.
   */
  recordSettings(): Record<string, unknown> {
    const settingsPath = path.join(this.userDataDir, "user-settings.json");
    const settingsContent = fs.readFileSync(settingsPath, "utf-8");
    return JSON.parse(settingsContent);
  }

  /**
   * Snapshots only the differences between the current settings and a previously recorded state.
   * Output is in git diff style for easy reading.
   */
  snapshotSettingsDelta(beforeSettings: Record<string, unknown>) {
    const afterSettings = this.recordSettings();

    const diffLines: string[] = [];

    const allKeys = new Set([
      ...Object.keys(beforeSettings),
      ...Object.keys(afterSettings),
    ]);

    // Sort keys for deterministic output
    const sortedKeys = Array.from(allKeys).sort();

    // Keys whose values should be redacted for deterministic snapshots
    const redactedKeys: Record<string, string> = {
      telemetryUserId: "[UUID]",
      lastShownReleaseNotesVersion: "[scrubbed]",
    };
    const ignoredKeys = new Set(["lastKnownPerformance"]);

    for (const key of sortedKeys) {
      if (ignoredKeys.has(key)) {
        continue;
      }

      const beforeValue = beforeSettings[key];
      const afterValue = afterSettings[key];
      const beforeExists = key in beforeSettings;
      const afterExists = key in afterSettings;

      // Format value with diff marker on each line for multiline values
      // Redact certain keys for deterministic snapshots
      const formatValue = (val: unknown, marker: "+" | "-") => {
        const displayVal = key in redactedKeys ? redactedKeys[key] : val;
        const lines = JSON.stringify(displayVal, null, 2).split("\n");
        return lines
          .map((line, i) => (i === 0 ? line : `${marker}   ${line}`))
          .join("\n");
      };

      if (!beforeExists && afterExists) {
        // Added
        diffLines.push(`+ "${key}": ${formatValue(afterValue, "+")}`);
      } else if (beforeExists && !afterExists) {
        // Removed
        diffLines.push(`- "${key}": ${formatValue(beforeValue, "-")}`);
      } else if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue)) {
        // Changed
        diffLines.push(`- "${key}": ${formatValue(beforeValue, "-")}`);
        diffLines.push(`+ "${key}": ${formatValue(afterValue, "+")}`);
      }
    }

    expect(diffLines.join("\n")).toMatchSnapshot();
  }

  async scrollToSettingsSection(sectionId: string) {
    const section = this.page.locator(`#${sectionId}`);
    await expect(section).toBeVisible();
    await section.scrollIntoViewIfNeeded();
  }

  async seedFakeModelSelection() {
    await this.page.evaluate(async (fakeLlmPort) => {
      const ipcRenderer = (window as any).electron.ipcRenderer;
      await ipcRenderer.invoke("create-custom-language-model-provider", {
        id: "testing",
        name: "test-provider",
        apiBaseUrl: `http://localhost:${fakeLlmPort}/v1`,
      });
      await ipcRenderer.invoke("create-custom-language-model", {
        apiName: "test-model",
        displayName: "test-model",
        providerId: "custom::testing",
      });
      await ipcRenderer.invoke("set-user-settings", {
        selectedModel: {
          provider: "custom::testing",
          name: "test-model",
        },
      });
    }, this.fakeLlmPort);
  }

  async addCustomTestModel({
    name,
    contextWindow,
  }: {
    name: string;
    contextWindow?: number;
  }) {
    await this.page.getByRole("heading", { name: "test-provider" }).click();
    await this.page
      .getByRole("button", { name: /Add Custom Model|افزودن مدل سفارشی/ })
      .click();
    const dialog = this.page.getByRole("dialog", {
      name: /Add Custom Model|افزودن مدل سفارشی/,
    });
    const modelIdInput = dialog.locator("#model-id");
    const modelNameInput = dialog.locator("#model-name");
    const contextWindowInput = dialog.locator("#context-window");
    const addModelButton = dialog.getByRole("button", {
      name: "اضافه کردن مدل",
    });

    await expect(async () => {
      await modelIdInput.fill(name);
      await expect(modelIdInput).toHaveValue(name, { timeout: 1_000 });
      await modelNameInput.fill(name);
      await expect(modelNameInput).toHaveValue(name, { timeout: 1_000 });
      if (contextWindow) {
        await contextWindowInput.fill(String(contextWindow));
        await expect(contextWindowInput).toHaveValue(String(contextWindow), {
          timeout: 1_000,
        });
      }
      await expect(addModelButton).toBeEnabled({ timeout: 1_000 });
      await addModelButton.click({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(dialog).toBeHidden({ timeout: 10_000 });
  }

  async setUpTestProviderApiKey() {
    // Fill in a test API key for the custom provider
    await this.page
      .getByPlaceholder(/Enter new.*API Key here/)
      .fill("test-api-key-12345");
    await this.page.getByRole("button", { name: "ذخیره کلید" }).click();
    // Wait for the key to be saved
    await expect(this.page.getByText(/test.+2345/)).toBeVisible();
  }

  async setUpcharehProvider() {
    await this.page.evaluate(async () => {
      const ipc = (window as any).electron.ipcRenderer;
      const settings = await ipc.invoke("get-user-settings");
      await ipc.invoke("set-user-settings", {
        enablecharehPro: true,
        providerSettings: {
          ...settings.providerSettings,
          auto: {
            ...settings.providerSettings?.auto,
            apiKey: { value: "testcharehkey" },
          },
        },
        selectedModel: { provider: "auto", name: "auto" },
      });
    });
  }
}
