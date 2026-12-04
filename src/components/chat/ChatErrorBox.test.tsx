import { fireEvent, render as renderUI, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import type { ReactElement } from "react";
import faErrors from "@/i18n/locales/fa/errors.json";
import enErrors from "@/i18n/locales/en/errors.json";
import { describe, expect, it, vi } from "vitest";
import { ChatErrorBox } from "./ChatErrorBox";

function render(ui: ReactElement, language = "fa") {
  const i18n = createInstance();
  void i18n.init({
    lng: language,
    fallbackLng: false,
    initImmediate: false,
    resources: { fa: { errors: faErrors }, en: { errors: enErrors } },
  });
  return renderUI(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

vi.mock("@/hooks/useFreeAgentQuota", () => ({
  useFreeAgentQuota: () => ({
    messagesLimit: 10,
    resetTime: null,
  }),
}));

vi.mock("@/hooks/useFreeModelQuota", () => ({
  useFreeModelQuota: () => ({
    messagesLimit: 5,
    resetTime: null,
  }),
}));

describe("ChatErrorBox Basic Agent quota error", () => {
  it("offers a non-retrying Build switch without an upgrade prompt", () => {
    const onDismiss = vi.fn();
    const onSwitchToBuildMode = vi.fn();

    render(
      <ChatErrorBox
        error='{"type":"FREE_AGENT_QUOTA_EXCEEDED","resetTime":1787295600000}'
        ischarehProEnabled={false}
        onDismiss={onDismiss}
        onSwitchToBuildMode={onSwitchToBuildMode}
      />,
    );

    expect(screen.getByText(/سهمیهٔ 10 پیام رایگان امروز/)).toBeTruthy();
    expect(screen.getByText(/سهمیه در ساعت/)).toBeTruthy();

    expect(screen.queryByText(/Upgrade to چاره Pro/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "تغییر به حالت ساخت" }));
    expect(onSwitchToBuildMode).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("explains that چاره Free must be changed before using Build", () => {
    render(
      <ChatErrorBox
        error='{"type":"FREE_AGENT_QUOTA_EXCEEDED","resetTime":1787295600000}'
        ischarehProEnabled={false}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByText(/ابتدا مدلی غیر از «چاره رایگان»/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "تغییر به حالت ساخت" }),
    ).toBeNull();
  });
});

describe("ChatErrorBox error presentation", () => {
  it("explains an incomplete provider response without English diagnostics", () => {
    render(
      <ChatErrorBox
        error="Error: charehError: missing_usage"
        ischarehProEnabled={false}
        onDismiss={vi.fn()}
      />,
    );
    const box = screen.getByTestId("chat-error-box");
    expect(box.textContent).not.toMatch(/[A-Za-z]/);
    expect(box.querySelector("a")?.getAttribute("href")).toBe(
      "https://chaareh.com",
    );
  });
  it.each([
    ["ReferenceError: selectedModel is not defined", faErrors.chat.internal],
    [
      "Sorry, there was an error processing your request: TypeError: fetch failed",
      faErrors.chat.network,
    ],
    [
      "Sorry, there was an error processing your request: Error: ECONNREFUSED",
      faErrors.chat.network,
    ],
    ["401 invalid API key", faErrors.chat.auth],
    ["429 rate limit exceeded", faErrors.chat.rateLimit],
    ["model foo not found", faErrors.chat.modelUnavailable],
    ["maximum context length exceeded", faErrors.chat.contextLimit],
    [
      'Engine protocol predict request returned 400: {"error":{"type":"exceed_context_size_error","n_prompt_tokens":18175,"n_ctx":8192}}',
      faErrors.chat.contextLimitWithCounts
        .replace("{{requested}}", "۱۸٬۱۷۵")
        .replace("{{capacity}}", "۸٬۱۹۲"),
    ],
    ["unrecognized provider problem", faErrors.chat.generic],
  ])(
    "renders Persian error text for %s, including with an English interface",
    (error, message) => {
      const onDismiss = vi.fn();
      render(
        <ChatErrorBox
          error={error}
          ischarehProEnabled={false}
          onDismiss={onDismiss}
        />,
        "en",
      );
      expect(screen.getByText(message)).toBeTruthy();
      expect(screen.queryByText(error)).toBeNull();
      expect(screen.queryByText(faErrors.chat.details)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "بستن پیام خطا" }));
      expect(onDismiss).toHaveBeenCalledOnce();
    },
  );

  it("preserves an existing Persian diagnostic without replacing its guidance", () => {
    const error =
      "در ارتباط با دستیار هوشمند خطایی رخ داد. لطفاً دوباره تلاش کنید.";
    render(
      <ChatErrorBox
        error={error}
        ischarehProEnabled={false}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText(error)).toBeTruthy();
    expect(screen.queryByText("جزئیات فنی")).toBeNull();
  });
  it("bounds long string errors in a scrollable region", () => {
    render(
      <ChatErrorBox
        error={`Implementer failures:\n${"Detailed failure line\n".repeat(200)}`}
        ischarehProEnabled
        onDismiss={vi.fn()}
      />,
    );

    const scrollRegion = screen
      .getByTestId("chat-error-box")
      .querySelector(".overflow-y-auto");
    expect(scrollRegion?.className).toContain("max-h-28");
    expect(scrollRegion?.className).toContain("scrollbar-on-hover");
  });
});
