import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { readSettings, writeSettings } from "@/main/settings";
import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { h } from "@/testing/hybrid.setup";
import type { UserSettings } from "@/lib/schemas";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

vi.mock("@/ipc/services/provider_api_key_validation_service", () => ({
  validateProviderApiKey: async ({ apiKey }: { apiKey: string }) => {
    if (apiKey !== "testcharehkey") {
      throw new charehError(
        "چاره rejected this API key.",
        charehErrorKind.Auth,
      );
    }
    return { ok: true };
  },
}));

const PRO_SETTINGS: Partial<UserSettings> = {
  enablecharehPro: true,
  providerSettings: {
    auto: {
      apiKey: { value: "testcharehkey" },
    },
  },
};

describe("settings actions (integration)", () => {
  let harness: HybridChatHarness;

  beforeAll(async () => {
    harness = await setupHybridChatHarness({
      electronMock: h,
      engine: true,
      settings: { isTestMode: true },
    });
  }, 60_000);

  afterAll(async () => {
    await harness?.dispose();
  });

  function resetSettings(settings: Partial<UserSettings> = {}) {
    writeSettings({
      telemetryConsent: "unset",
      maxToolCallSteps: undefined,
      enablecharehPro: false,
      providerSettings: {},
      enableProLazyEditsMode: true,
      proLazyEditsMode: "v1",
      enableProSmartFilesContextMode: true,
      proSmartContextOption: "deep",
      ...settings,
    });
  }

  it("accepts telemetry from the privacy banner", async () => {
    resetSettings();

    harness.mountSurface({ route: "/", withPrivacyBanner: true });
    fireEvent.click(await screen.findByTestId("telemetry-accept-button"));

    await waitFor(() =>
      expect(readSettings().telemetryConsent).toBe("opted_in"),
    );
    expect(screen.queryByTestId("telemetry-accept-button")).toBeNull();
  });

  it("rejects telemetry from the privacy banner", async () => {
    resetSettings();

    harness.mountSurface({ route: "/", withPrivacyBanner: true });
    fireEvent.click(await screen.findByTestId("telemetry-reject-button"));

    await waitFor(() =>
      expect(readSettings().telemetryConsent).toBe("opted_out"),
    );
    expect(screen.queryByTestId("telemetry-reject-button")).toBeNull();
  });

  it("hides the privacy banner for later without changing telemetry settings", async () => {
    resetSettings();

    harness.mountSurface({ route: "/", withPrivacyBanner: true });
    fireEvent.click(await screen.findByTestId("telemetry-later-button"));

    await waitFor(() =>
      expect(screen.queryByTestId("telemetry-later-button")).toBeNull(),
    );
    expect(readSettings().telemetryConsent).toBe("unset");
  });

  it("persists max tool call step selections from settings", async () => {
    resetSettings(PRO_SETTINGS);

    harness.mountSurface({ route: "/settings" });
    const trigger = await screen.findByRole("combobox", {
      name: "Max Tool Calls (Agent)",
    });

    await harness.selectFromBaseUiSelect(trigger, "Low (25)");
    await waitFor(() => expect(readSettings().maxToolCallSteps).toBe(25));

    await harness.selectFromBaseUiSelect(trigger, "High (200)");
    await waitFor(() => expect(readSettings().maxToolCallSteps).toBe(200));

    await harness.selectFromBaseUiSelect(trigger, "Default (100)");
    await waitFor(() =>
      expect(readSettings().maxToolCallSteps).toBeUndefined(),
    );
  }, 20_000);

  it("validates چاره keys before saving provider settings", async () => {
    resetSettings();

    harness.mountSurface({
      route: "/settings/providers/$provider",
      params: { provider: "auto" },
    });

    const keyInput = await screen.findByRole("textbox", {
      name: "Set چاره API Key",
    });
    fireEvent.change(keyInput, { target: { value: "invalid-chareh-key" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیرهٔ کلید" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", { name: "API key rejected" }),
    ).toBeTruthy();
    expect(within(dialog).getByText(/چاره rejected this API key/)).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Try another API key" }),
    );
    await waitFor(() => expect(dialog.isConnected).toBe(false));
    expect(readSettings().providerSettings.auto).toBeUndefined();
    expect(readSettings().enablecharehPro).not.toBe(true);

    fireEvent.change(keyInput, { target: { value: "testcharehkey" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیرهٔ کلید" }));

    await screen.findByText("کلید فعلی (تنظیمات)");
    await waitFor(() => {
      const settings = readSettings();
      expect(settings.providerSettings.auto?.apiKey?.value).toBe(
        "testcharehkey",
      );
      expect(settings.enablecharehPro).toBe(true);
    });
  }, 60_000);
});
