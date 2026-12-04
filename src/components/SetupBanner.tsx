import { useNavigate } from "@tanstack/react-router";
import {
  CircleCheck,
  ChevronRight,
  GiftIcon,
  Play,
  Settings,
} from "lucide-react";
import { useFirstPromptSaga } from "@/first_prompt/FirstPromptProvider";
import { providerSettingsRoute } from "@/routes/settings/providers/$provider";
import { SECTION_IDS } from "@/lib/settingsSearchIndex";

import SetupProviderCard from "@/components/SetupProviderCard";

import { ipc } from "@/ipc/types";
import { cn } from "@/lib/utils";
import { usePostHog } from "posthog-js/react";
import { useLanguageModelProviders } from "@/hooks/useLanguageModelProviders";
import { useScrollAndNavigateTo } from "@/hooks/useScrollAndNavigateTo";
import { useSettings } from "@/hooks/useSettings";
import { useQuery } from "@tanstack/react-query";
// @ts-ignore
import googleIcon from "../../assets/ai-logos/google-g-icon.svg";
// @ts-ignore
import openrouterLogo from "../../assets/ai-logos/openrouter-logo.png";

export function SetupBanner({
  variant = "inline",
  forceShow = false,
}: {
  variant?: "inline" | "dialog";
  forceShow?: boolean;
}) {
  const posthog = usePostHog();
  const navigate = useNavigate();
  const { hasArmedPayload: hasPendingPrompt } = useFirstPromptSaga();
  const { isAnyProviderSetup, isLoading: loading } =
    useLanguageModelProviders();
  const { settings, loading: settingsLoading } = useSettings();
  const { data: codexSubscription, isLoading: codexLoading } = useQuery({
    queryKey: ["setup-banner-codex-subscription"],
    queryFn: () => ipc.codexSubscription.getStatus(),
    staleTime: 15_000,
  });
  const { data: claudeSubscription, isLoading: claudeLoading } = useQuery({
    queryKey: ["setup-banner-claude-subscription"],
    queryFn: () => ipc.claudeSubscription.getStatus(),
    staleTime: 15_000,
  });

  const settingsScrollAndNavigateTo = useScrollAndNavigateTo("/settings", {
    behavior: "smooth",
    block: "start",
  });

  const handleGoogleSetupClick = () => {
    posthog.capture("setup-flow:ai-provider-setup:google:click");
    navigate({
      to: providerSettingsRoute.id,
      params: { provider: "google" },
    });
  };

  const handleOpenRouterSetupClick = () => {
    posthog.capture("setup-flow:ai-provider-setup:openrouter:click");
    navigate({
      to: providerSettingsRoute.id,
      params: { provider: "openrouter" },
    });
  };
  const handleOtherProvidersClick = () => {
    posthog.capture("setup-flow:ai-provider-setup:other:click");
    settingsScrollAndNavigateTo(SECTION_IDS.providers);
  };

  const hasProviderSetup =
    isAnyProviderSetup() ||
    settings?.selectedModel.provider === "codex-subscription" ||
    settings?.selectedModel.provider === "claude-subscription" ||
    codexSubscription?.authenticated === true ||
    claudeSubscription?.authenticated === true;
  const isCheckingProviders =
    loading || settingsLoading || codexLoading || claudeLoading;

  const itemsNeedAction: string[] = [];
  if (!hasProviderSetup && !isCheckingProviders) {
    itemsNeedAction.push("ai-setup");
  }

  if (itemsNeedAction.length === 0 && !forceShow) {
    return null;
  }

  return (
    <>
      <div
        className={cn(
          "w-full rounded-lg bg-background px-5 py-5",
          variant === "inline" && "mb-6 border border-border shadow-sm",
        )}
      >
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {hasProviderSetup
              ? "مدیریت تنظیمات هوش مصنوعی"
              : variant === "dialog"
                ? "تقریباً آماده ساخت هستید"
                : "برای شروع ساخت به هوش مصنوعی متصل شوید"}
          </h2>
          {variant === "dialog" && hasPendingPrompt && !hasProviderSetup ? (
            <p className="mt-2 flex items-center justify-center gap-1.5 text-sm leading-6 text-muted-foreground">
              <CircleCheck
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              متن درخواست شما ذخیره شد — به‌محض اتصال، ارسال می‌شود.
            </p>
          ) : (
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {hasProviderSetup
                ? "نحوه دسترسی چاره به هوش مصنوعی را تغییر دهید."
                : "چاره برای ساخت برنامه شما از هوش مصنوعی استفاده می‌کند."}
            </p>
          )}
        </div>

        <div className="mt-5">
          <p className="mb-2 text-sm font-medium text-muted-foreground">
            یک ارائه‌دهنده را متصل کنید
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <ProviderOptionButton
              label="OpenRouter"
              chip="Free"
              onClick={handleOpenRouterSetupClick}
              icon={
                <img
                  src={openrouterLogo}
                  alt="OpenRouter"
                  className="size-4 dark:invert"
                />
              }
            />
            <ProviderOptionButton
              label="Google"
              chip="Free"
              onClick={handleGoogleSetupClick}
              icon={<img src={googleIcon} alt="Google" className="size-4" />}
            />
            <ProviderOptionButton
              label="Other providers"
              onClick={handleOtherProvidersClick}
              icon={<Settings className="size-4 text-muted-foreground" />}
            />
          </div>
        </div>

        <div className="mt-4 flex w-full flex-col items-center justify-around gap-2 text-xs sm:flex-row">
          <button
            type="button"
            onClick={() => {
              ipc.system.openExternalUrl("https://chaareh.com");
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-primary hover:underline"
          >
            <span className="inline-flex h-3.5 w-4 items-center justify-center rounded-[3px] bg-red-600 text-white">
              <Play
                aria-hidden="true"
                className="ml-0.5 size-2 fill-current stroke-current"
              />
            </span>
            مشاهدهٔ راهنمای مرحله‌به‌مرحله
          </button>
        </div>
      </div>
    </>
  );
}

function ProviderOptionButton({
  label,
  icon,
  chip,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  chip?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-(--background-lighter) px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-background">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {chip ? (
        <span className="shrink-0 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-1.5 py-px text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-300">
          {chip}
        </span>
      ) : (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      )}
    </button>
  );
}

export const OpenRouterSetupBanner = ({
  className,
}: {
  className?: string;
}) => {
  const posthog = usePostHog();
  const navigate = useNavigate();
  return (
    <SetupProviderCard
      className={cn("mt-2", className)}
      variant="openrouter"
      onClick={() => {
        posthog.capture("setup-flow:ai-provider-setup:openrouter:click");
        navigate({
          to: providerSettingsRoute.id,
          params: { provider: "openrouter" },
        });
      }}
      tabIndex={0}
      leadingIcon={
        <img
          src={openrouterLogo}
          alt="OpenRouter"
          className="w-4 h-4 dark:invert"
        />
      }
      title="تنظیم کلید دسترسی اوپن‌روتر"
      chip={
        <>
          <GiftIcon className="w-3 h-3" />
          Free models available
        </>
      }
    />
  );
};
