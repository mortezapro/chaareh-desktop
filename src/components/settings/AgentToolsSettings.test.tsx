import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import faSettings from "@/i18n/locales/fa/settings.json";
import { AgentToolsSettings } from "./AgentToolsSettings";

const mocks = vi.hoisted(() => ({
  setConsent: vi.fn(),
  consent: "ask" as "ask" | "always" | "never",
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "fa" },
    t: (key: string) =>
      faSettings.agentPermissions[
        key.replace(
          "agentPermissions.",
          "",
        ) as keyof typeof faSettings.agentPermissions
      ] ?? key,
  }),
}));

vi.mock("@/hooks/useAgentTools", () => ({
  useAgentTools: () => ({
    isLoading: false,
    setConsent: mocks.setConsent,
    tools: ["add_dependency", "execute_sql", "web_crawl"].map((name) => ({
      name,
      description: "Tool description",
      consent: mocks.consent,
      isAllowedByDefault: false,
    })),
  }),
}));

describe("Persian agent tool permissions", () => {
  beforeEach(() => {
    mocks.consent = "ask";
    mocks.setConsent.mockReset();
  });

  it.each([
    ["ask", "همیشه بپرس"],
    ["always", "همیشه اجازه بده"],
    ["never", "هرگز اجازه نده"],
  ] as const)(
    "displays the Persian label for %s before opening the menu",
    (consent, label) => {
      mocks.consent = consent;
      render(<AgentToolsSettings />);
      for (const trigger of screen.getAllByRole("combobox")) {
        expect(trigger.textContent).toContain(label);
        expect(trigger.textContent).not.toContain(consent);
      }
    },
  );

  it("uses the inherited UI font for Persian tool titles", () => {
    render(<AgentToolsSettings />);
    for (const title of [
      "نصب وابستگی‌ها",
      "اجرای دستور پایگاه داده",
      "خواندن صفحهٔ وب",
    ]) {
      expect(screen.getByText(title).closest(".font-mono")).toBeNull();
    }
  });

  it("persists the internal consent value when a Persian option is selected", async () => {
    const user = userEvent.setup();
    render(<AgentToolsSettings />);
    await user.click(screen.getAllByRole("combobox")[0]);
    await user.click(
      await screen.findByRole("option", { name: "همیشه اجازه بده" }),
    );
    await waitFor(() =>
      expect(mocks.setConsent).toHaveBeenCalledWith({
        toolName: "add_dependency",
        consent: "always",
      }),
    );
  });
});
