import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiKeyConfiguration } from "./ApiKeyConfiguration";

function renderApiKeyConfiguration({
  isSaving = false,
  isTesting = false,
}: {
  isSaving?: boolean;
  isTesting?: boolean;
} = {}) {
  return render(
    <ApiKeyConfiguration
      provider="google"
      providerDisplayName="Google"
      settings={
        {
          providerSettings: {
            google: {
              apiKey: { value: "test-google-key" },
            },
          },
        } as any
      }
      envVars={{}}
      envVarName="GOOGLE_API_KEY"
      isSaving={isSaving}
      isTesting={isTesting}
      saveError={null}
      testSuccessMessage={null}
      apiKeyInput="new-google-key"
      onApiKeyInputChange={vi.fn()}
      onSaveKey={vi.fn()}
      onTestKey={vi.fn()}
      onDeleteKey={vi.fn()}
      ischareh={false}
      updateSettings={vi.fn()}
    />,
  );
}

describe("ApiKeyConfiguration", () => {
  it("shows only the test button as testing during key tests", () => {
    renderApiKeyConfiguration({ isTesting: true });

    expect(
      (screen.getByRole("button", { name: "ذخیرهٔ کلید" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "در حال آزمایش...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "در حال ذخیره..." }),
    ).toBeNull();
  });

  it("shows only the save button as saving during key saves", () => {
    renderApiKeyConfiguration({ isSaving: true });

    expect(
      (
        screen.getByRole("button", {
          name: "در حال ذخیره...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "آزمایش کلید" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "در حال آزمایش..." }),
    ).toBeNull();
  });
});
