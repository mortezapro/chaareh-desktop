import { useTranslation } from "react-i18next";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import {
  attachmentsAtom,
  hasManuallySelectedChatModeAtom,
  homeChatInputValueAtom,
  homeSelectedAppAtom,
} from "../atoms/chatAtoms";
import { useSettings } from "@/hooks/useSettings";
import { useEffect, useCallback, useMemo } from "react";
import { HomeChatInput } from "@/components/chat/HomeChatInput";

import type { FileAttachment } from "@/ipc/types";
import type { ListedApp } from "@/ipc/types/app";
import { hascharehProKey, type ChatMode } from "@/lib/schemas";
import {
  FREE_PRO_MODEL_FALLBACK_CHAT_MODE,
  isFreeProBuildModeCombination,
} from "@/lib/freeProModel";
import { useLanguageModelProviders } from "@/hooks/useLanguageModelProviders";
import { Check, Circle, LoaderCircle, Sparkles, Zap } from "lucide-react";
import {
  useFirstPromptSaga,
  useFirstPromptSend,
} from "@/first_prompt/FirstPromptProvider";
import { getHomeDefaultChatMode } from "@/lib/homeChatMode";
import { useQuery } from "@tanstack/react-query";
import { ipc } from "@/ipc/types";

// Adding an export for attachments
export interface HomeSubmitOptions {
  attachments?: FileAttachment[];
  selectedApp?: ListedApp;
}

type LoadingPhase = "creating" | "postCreate" | "dispatching" | "navigating";

const NEW_APP_PHASES: LoadingPhase[] = [
  "creating",
  "postCreate",
  "dispatching",
  "navigating",
];

const EXISTING_APP_PHASES: LoadingPhase[] = ["dispatching", "navigating"];

function HomeLoadingExperience({
  phase,
  isExistingAppSubmission,
}: {
  phase: LoadingPhase;
  isExistingAppSubmission: boolean;
}) {
  const { t } = useTranslation("home");
  const phases = isExistingAppSubmission ? EXISTING_APP_PHASES : NEW_APP_PHASES;
  const activeIndex = Math.max(0, phases.indexOf(phase));
  const progress = ((activeIndex + 1) / phases.length) * 100;
  const stepKeys = isExistingAppSubmission
    ? (["preparingChat", "openingWorkspace"] as const)
    : ([
        "creatingWorkspace",
        "preparingProject",
        "sendingRequest",
        "openingWorkspace",
      ] as const);

  return (
    <main className="relative flex min-h-full w-full items-center justify-center overflow-hidden p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_42%)]"
      />
      <section
        role="status"
        aria-live="polite"
        aria-label={t("loadingExperience.statusLabel")}
        className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-border/70 bg-card/80 px-6 py-8 shadow-2xl shadow-primary/5 backdrop-blur-xl sm:px-10 sm:py-10"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
        />

        <div className="flex flex-col items-center text-center">
          <div className="relative mb-6 grid size-20 place-items-center">
            <div className="absolute inset-0 animate-ping rounded-full bg-primary/10 [animation-duration:2.4s]" />
            <div className="absolute inset-1 animate-spin rounded-full border border-transparent border-t-primary/70 [animation-duration:1.8s]" />
            <div className="grid size-14 place-items-center rounded-2xl border border-primary/20 bg-primary/10 shadow-lg shadow-primary/10">
              <Sparkles aria-hidden="true" className="size-6 text-primary" />
            </div>
          </div>

          <p className="mb-2 text-xs font-semibold tracking-[0.2em] text-primary uppercase">
            {t("loadingExperience.eyebrow")}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {isExistingAppSubmission ? t("startingChat") : t("buildingApp")}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
            {isExistingAppSubmission
              ? t("creatingNewChat")
              : t("loadingExperience.description")}
          </p>
        </div>

        <div className="mt-8">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary/70 to-primary transition-[width] duration-700 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("loadingExperience.progress")}</span>
            <span className="tabular-nums">{Math.round(progress)}%</span>
          </div>
        </div>

        <ol className="mt-6 space-y-2">
          {stepKeys.map((stepKey, index) => {
            const isComplete = index < activeIndex;
            const isActive = index === activeIndex;

            return (
              <li
                key={stepKey}
                aria-current={isActive ? "step" : undefined}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-300 ${
                  isActive
                    ? "border-primary/20 bg-primary/8 text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                <span className="grid size-6 shrink-0 place-items-center">
                  {isComplete ? (
                    <Check aria-hidden="true" className="size-4 text-primary" />
                  ) : isActive ? (
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 animate-spin text-primary"
                    />
                  ) : (
                    <Circle aria-hidden="true" className="size-3 opacity-35" />
                  )}
                </span>
                <span className="text-sm font-medium">
                  {t(`loadingExperience.steps.${stepKey}`)}
                </span>
                {isActive && (
                  <span className="ms-auto text-xs text-primary">
                    {t("loadingExperience.inProgress")}
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        <p className="mt-7 text-center text-xs text-muted-foreground/80">
          {t("loadingExperience.keepOpen")}
        </p>
      </section>
    </main>
  );
}

export default function HomePage() {
  const { t } = useTranslation("home");
  const inputValue = useAtomValue(homeChatInputValueAtom);
  const selectedApp = useAtomValue(homeSelectedAppAtom);
  const attachments = useAtomValue(attachmentsAtom);
  const firstPromptSaga = useFirstPromptSaga();
  const sendFirstPrompt = useFirstPromptSend();
  const navigate = useNavigate();
  const search = useSearch({ from: "/" });
  const { settings, envVars, loading: isSettingsLoading } = useSettings();
  const { isAnyProviderSetup, isLoading: isLoadingLanguageModelProviders } =
    useLanguageModelProviders();
  const hascharehProApiKey = settings ? hascharehProKey(settings) : false;
  const hasConfiguredAiProvider =
    !isLoadingLanguageModelProviders && isAnyProviderSetup();
  const {
    data: codexSubscription,
    isLoading: isLoadingCodexSubscription,
    isError: hasCodexSubscriptionStatusError,
  } = useQuery({
    queryKey: ["home-codex-subscription"],
    queryFn: () => ipc.codexSubscription.getStatus(),
    // A ChatGPT login can complete outside this route. Always refresh when
    // returning home so a cached pre-login status cannot show setup again.
    staleTime: 0,
    refetchOnMount: "always",
    // The browser-based login can finish while Home stays mounted. Refresh a
    // usable-but-signed-out backend until it observes the completed login;
    // unavailable backends are not retried in the background.
    refetchInterval: (query) =>
      query.state.data?.available === true &&
      query.state.data.authenticated === false
        ? 5_000
        : false,
  });
  const {
    data: claudeSubscription,
    isLoading: isLoadingClaudeSubscription,
    isError: hasClaudeSubscriptionStatusError,
  } = useQuery({
    queryKey: ["home-claude-subscription"],
    queryFn: () => ipc.claudeSubscription.getStatus(),
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.available === true &&
      query.state.data.authenticated === false
        ? 5_000
        : false,
  });
  const hasUsableAIConnection =
    hasConfiguredAiProvider ||
    hascharehProApiKey ||
    settings?.selectedModel.provider === "codex-subscription" ||
    settings?.selectedModel.provider === "claude-subscription" ||
    codexSubscription?.authenticated === true ||
    claudeSubscription?.authenticated === true;
  const homeInitialChatMode = useMemo<ChatMode | undefined>(() => {
    if (!settings) {
      return undefined;
    }

    return getHomeDefaultChatMode(settings, envVars);
  }, [envVars, settings]);

  // Get the appId from search params
  const appId = search.appId ? Number(search.appId) : null;

  // Redirect to app details page if appId is present. Use `replace` so the
  // intermediate `/?appId=…` entry doesn't sit in history and trap the back
  // button on app-details in a redirect loop.
  useEffect(() => {
    if (appId) {
      navigate({ to: "/app-details", search: { appId }, replace: true });
    }
  }, [appId, navigate]);

  const hasManuallySelectedChatMode = useAtomValue(
    hasManuallySelectedChatModeAtom,
  );

  // Honor a manually picked mode (e.g. "plan") on submit; otherwise fall back
  // to the effective default so it still tracks provider/quota state. Apply the
  // Free Pro fallback for an invalid build-mode + free-pro-model combination.
  const homeSubmitChatMode = useMemo<ChatMode | undefined>(() => {
    const selected =
      hasManuallySelectedChatMode && settings?.selectedChatMode
        ? settings.selectedChatMode
        : homeInitialChatMode;
    if (
      settings &&
      isFreeProBuildModeCombination(settings.selectedModel, selected)
    ) {
      return FREE_PRO_MODEL_FALLBACK_CHAT_MODE;
    }
    return selected;
  }, [settings, homeInitialChatMode, hasManuallySelectedChatMode]);

  const handleSubmit = useCallback(
    (options?: HomeSubmitOptions) => {
      const submittedAttachments = options?.attachments ?? [];
      if (!inputValue.trim() && submittedAttachments.length === 0) return false;
      return sendFirstPrompt({
        type: "SUBMIT",
        payload: {
          prompt: inputValue,
          attachments: submittedAttachments,
          selectedApp: options?.selectedApp,
          chatMode: homeSubmitChatMode,
          isChatModeExplicit: hasManuallySelectedChatMode,
        },
      });
    },
    [
      hasManuallySelectedChatMode,
      homeSubmitChatMode,
      inputValue,
      sendFirstPrompt,
    ],
  );

  const isLoading = [
    "creating",
    "postCreate",
    "dispatching",
    "navigating",
  ].includes(firstPromptSaga.phase);
  const isCheckingProviders = firstPromptSaga.phase === "checkingProviders";

  // Loading overlay for app creation
  if (isLoading) {
    return (
      <HomeLoadingExperience
        phase={firstPromptSaga.phase as LoadingPhase}
        isExistingAppSubmission={firstPromptSaga.isExistingAppSubmission}
      />
    );
  }

  // Main Home Page Content
  return (
    <main className="desktop-home flex min-h-full w-full flex-col bg-[radial-gradient(circle_at_top,color-mix(in_oklab,var(--primary)_8%,transparent),transparent_34%)]">
      <section className="m-auto w-full max-w-4xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="p-5 sm:p-8">
          <div className="mb-7 text-center">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {t("buildTitle")}
            </h1>
          </div>
          <HomeChatInput
            onSubmit={handleSubmit}
            disabled={isCheckingProviders}
          />

          {!isSettingsLoading &&
            !isLoadingLanguageModelProviders &&
            !isLoadingCodexSubscription &&
            !isLoadingClaudeSubscription &&
            !hasCodexSubscriptionStatusError &&
            !hasClaudeSubscriptionStatusError &&
            !hasUsableAIConnection && (
              <div className="-mt-2 flex justify-end px-4">
                <button
                  type="button"
                  onClick={() => {
                    sendFirstPrompt({
                      type: "ARM_FOR_SETUP",
                      payload: {
                        prompt: inputValue,
                        attachments,
                        selectedApp: selectedApp ?? undefined,
                        chatMode: homeSubmitChatMode,
                        isChatModeExplicit: hasManuallySelectedChatMode,
                      },
                    });
                  }}
                  className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Zap aria-hidden="true" className="size-3.5" />
                  {t("connectAiSetup")}
                </button>
              </div>
            )}
        </div>
      </section>
    </main>
  );
}
