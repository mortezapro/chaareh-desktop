import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { TaskCostReview } from "../../src/components/chat/TaskCostReview";
import fa from "../../src/i18n/locales/fa/chat.json";
import en from "../../src/i18n/locales/en/chat.json";
import "../../src/styles/globals.css";

const language = new URLSearchParams(location.search).get("lang") || "fa";
const i18n = createInstance();
await i18n.init({
  lng: language,
  fallbackLng: "en",
  resources: { fa: { chat: fa }, en: { chat: en } },
  defaultNS: "chat",
  interpolation: { escapeValue: false },
});
document.documentElement.lang = language;
document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
document.documentElement.classList.toggle(
  "dark",
  new URLSearchParams(location.search).get("theme") !== "light",
);
document.body.style.cssText =
  "margin:0;background:var(--background);color:var(--foreground);padding:20px;font-family:'Yekan Bakh',sans-serif;";
function Preview() {
  const [cap, setCap] = useState("25000000");
  const [revision, setRevision] = useState(0);
  const [finished, setFinished] = useState("");
  return (
    <main style={{ maxWidth: 520, margin: "0 auto" }}>
      {finished ? (
        <p role="status">{finished}</p>
      ) : (
        <TaskCostReview
          key={revision}
          expiresAt={new Date(Date.now() + 600000).toISOString()}
          preview={{
            accountingVersion: "credits_v1",
            unit: "credits",
            teamId: null,
            walletId: null,
            fundingKind: "paid",
            asOf: new Date().toISOString(),
            estimatedInputTokens: "12450",
            estimatedMinMicrocredits: "3200000",
            estimatedMaxMicrocredits: "12800000",
            maxSpendMicrocredits: cap,
            tariffVersion: "chareh-v1",
            availableMicrocredits: "248500000",
            reservedMicrocredits: "0",
            authorizedMicrocredits: "248500000",
            memberRemainingMicrocredits: null,
            warningPolicy: { version: "budget_preview_v1", percent: 80 },
            warnings: [],
            estimateOnly: true,
          }}
          onDecision={async (decision) => {
            await new Promise((resolve) => setTimeout(resolve, 120));
            if (decision.type === "revise") {
              setCap(decision.cap);
              setRevision((value) => value + 1);
            } else
              setFinished(
                decision.type === "approve"
                  ? "Approved task started"
                  : "Task cancelled before execution",
              );
          }}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <I18nextProvider i18n={i18n}>
      <Preview />
    </I18nextProvider>
  </QueryClientProvider>,
);
