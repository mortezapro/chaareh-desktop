import { useState } from "react";
import {
  ArrowUp,
  Info,
  KeyRound,
  Trash2,
  Clipboard,
  Eye,
  EyeOff,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AzureConfiguration } from "./AzureConfiguration";
import { VertexConfiguration } from "./VertexConfiguration";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { UserSettings } from "@/lib/schemas";
import { showError } from "@/lib/toast";

// Helper function to mask ENV API keys (move or duplicate if needed elsewhere)
const maskEnvApiKey = (key: string | undefined): string => {
  if (!key) return "Not Set";
  if (key.length < 8) return "****";
  return `${key.substring(0, 4)}...${key.substring(key.length - 4)}`;
};

const maskUserApiKey = (key: string | undefined): string => {
  if (!key) return "Not Set";
  if (key.length < 12) return "••••••••";
  return key.slice(0, 4) + "••••••••" + key.slice(-4);
};

interface ApiKeyConfigurationProps {
  provider: string;
  providerDisplayName: string;
  settings: UserSettings | null | undefined;
  envVars: Record<string, string | undefined>;
  envVarName?: string;
  isSaving: boolean;
  isTesting: boolean;
  saveError: string | null;
  testSuccessMessage: string | null;
  apiKeyInput: string;
  onApiKeyInputChange: (value: string) => void;
  onSaveKey: (value: string) => Promise<void>;
  onTestKey?: (value: string) => Promise<void>;
  onDeleteKey: () => Promise<void>;
  ischareh: boolean;
  updateSettings: (settings: Partial<UserSettings>) => Promise<UserSettings>;
  highlightPasteButton?: boolean;
  onDismissPasteHighlight?: () => void;
}

export function ApiKeyConfiguration({
  provider,
  providerDisplayName,
  settings,
  envVars,
  envVarName,
  isSaving,
  isTesting,
  saveError,
  testSuccessMessage,
  apiKeyInput,
  onApiKeyInputChange,
  onSaveKey,
  onTestKey,
  onDeleteKey,
  ischareh,
  updateSettings,
  highlightPasteButton = false,
  onDismissPasteHighlight,
}: ApiKeyConfigurationProps) {
  const [showUserApiKey, setShowUserApiKey] = useState(false);
  const [prevProvider, setPrevProvider] = useState(provider);

  // Render-phase state update: synchronously reset key visibility when switching providers.
  if (provider !== prevProvider) {
    setPrevProvider(provider);
    setShowUserApiKey(false);
  }

  const handleSave = async (value: string) => {
    await onSaveKey(value);
    setShowUserApiKey(false);
  };

  // Special handling for Azure OpenAI which requires environment variables
  if (provider === "azure") {
    return (
      <AzureConfiguration
        settings={settings}
        envVars={envVars}
        updateSettings={updateSettings}
      />
    );
  }
  // Special handling for Google Vertex AI which uses service account credentials
  if (provider === "vertex") {
    return <VertexConfiguration />;
  }

  const envApiKey = envVarName ? envVars[envVarName] : undefined;
  const userApiKey = settings?.providerSettings?.[provider]?.apiKey?.value;

  const isValidUserKey =
    !!userApiKey &&
    !userApiKey.startsWith("Invalid Key") &&
    userApiKey !== "Not Set";
  const hasEnvKey = !!envApiKey;
  const isMutatingKey = isSaving || isTesting;

  const activeKeySource = isValidUserKey
    ? "settings"
    : hasEnvKey
      ? "env"
      : "none";

  const defaultAccordionValue = [];
  if (isValidUserKey || !hasEnvKey) {
    defaultAccordionValue.push("settings-key");
  }
  if (!ischareh && hasEnvKey) {
    defaultAccordionValue.push("env-key");
  }

  return (
    <Accordion
      multiple
      className="w-full space-y-4"
      defaultValue={defaultAccordionValue}
    >
      <AccordionItem
        value="settings-key"
        className="border rounded-lg px-4 bg-(--background-lightest)"
      >
        <AccordionTrigger className="text-lg font-medium hover:no-underline cursor-pointer">
          کلید API از تنظیمات
        </AccordionTrigger>
        <AccordionContent className="pt-4 ">
          {isValidUserKey && (
            <Alert variant="default" className="mb-4">
              <KeyRound className="h-4 w-4" />
              <AlertTitle className="flex justify-between items-center">
                <span>کلید فعلی (تنظیمات)</span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={onDeleteKey}
                  disabled={isMutatingKey}
                  className="flex items-center gap-1 h-7 px-2"
                >
                  <Trash2 className="h-4 w-4" />
                  {isSaving ? "در حال حذف..." : "حذف"}
                </Button>
              </AlertTitle>
              <AlertDescription>
                <div className="flex items-center justify-between gap-2 w-full">
                  <p className="font-mono text-sm break-all mr-2">
                    {showUserApiKey ? userApiKey : maskUserApiKey(userApiKey)}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      showUserApiKey ? "Hide API key" : "Show API key"
                    }
                    onClick={() => setShowUserApiKey((prev) => !prev)}
                    className="text-muted-foreground hover:text-foreground shrink-0"
                  >
                    {showUserApiKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </Button>
                </div>
                {activeKeySource === "settings" && (
                  <p className="text-xs text-green-600 dark:text-green-400 mt-1">
                    This key is currently active.
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <label
              htmlFor="apiKeyInput"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              {isValidUserKey ? "Update" : "Set"} {providerDisplayName} API Key
            </label>
            <div className="flex items-start space-x-2">
              <Input
                id="apiKeyInput"
                value={apiKeyInput}
                onChange={(e) => onApiKeyInputChange(e.target.value)}
                placeholder={`کلید API جدید ${providerDisplayName} را اینجا وارد کنید`}
                className={`flex-grow ${saveError ? "border-red-500" : ""}`}
              />
              <Popover
                open={highlightPasteButton}
                onOpenChange={(open) => {
                  if (!open) {
                    onDismissPasteHighlight?.();
                  }
                }}
              >
                <PopoverTrigger
                  render={
                    <Button
                      onClick={async () => {
                        let text = "";
                        try {
                          text = await navigator.clipboard.readText();
                        } catch (error) {
                          showError("چسباندن از کلیپ‌بورد ناموفق بود");
                          console.error(
                            "چسباندن از کلیپ‌بورد ناموفق بود",
                            error,
                          );
                          return;
                        }

                        if (text) {
                          await handleSave(text);
                        }
                      }}
                      disabled={isMutatingKey}
                      variant={apiKeyInput ? "outline" : "default"}
                      className={
                        highlightPasteButton
                          ? "ring-4 ring-primary/60 shadow-lg shadow-primary/30"
                          : undefined
                      }
                      title="چسباندن از کلیپ‌بورد و ذخیره"
                    >
                      <Clipboard className="h-4 w-4" />
                      چسباندن و ذخیره
                    </Button>
                  }
                />
                <PopoverContent
                  side="bottom"
                  align="center"
                  className="w-fit py-2 px-3 bg-background text-primary shadow-lg ring-1 ring-primary/40"
                >
                  <div className="text-sm font-semibold flex items-center gap-1">
                    <ArrowUp /> کلید API را کپی کرده‌اید؟ برای چسباندن و ذخیره
                    کلیک کنید
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                onClick={() => handleSave(apiKeyInput)}
                disabled={isMutatingKey || !apiKeyInput}
                variant={apiKeyInput ? "default" : "outline"}
              >
                {isSaving ? "در حال ذخیره..." : "ذخیرهٔ کلید"}
              </Button>
              {onTestKey && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onTestKey(apiKeyInput || userApiKey || "")}
                  disabled={isMutatingKey || (!apiKeyInput && !userApiKey)}
                >
                  {isTesting ? "در حال آزمایش..." : "آزمایش کلید"}
                </Button>
              )}
            </div>
            {saveError && <p className="text-xs text-red-600">{saveError}</p>}
            {testSuccessMessage && (
              <p className="text-xs text-green-600 dark:text-green-400">
                {testSuccessMessage}
              </p>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400">
              تنظیم کلید در اینجا، جای متغیر محیطی را می‌گیرد (اگر تنظیم شده
              باشد).
            </p>
          </div>
        </AccordionContent>
      </AccordionItem>

      {!ischareh && envVarName && (
        <AccordionItem
          value="env-key"
          className="border rounded-lg px-4 bg-(--background-lightest)"
        >
          <AccordionTrigger className="text-lg font-medium hover:no-underline cursor-pointer">
            کلید API از متغیر محیطی
          </AccordionTrigger>
          <AccordionContent className="pt-4">
            {hasEnvKey ? (
              <Alert variant="default">
                <KeyRound className="h-4 w-4" />
                <AlertTitle>کلید متغیر محیطی ({envVarName})</AlertTitle>
                <AlertDescription>
                  <p className="font-mono text-sm">
                    {maskEnvApiKey(envApiKey)}
                  </p>
                  {activeKeySource === "env" && (
                    <p className="text-xs text-green-600 dark:text-green-400 mt-1">
                      این کلید اکنون فعال است (کلیدی در تنظیمات وجود ندارد).
                    </p>
                  )}
                  {activeKeySource === "settings" && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">
                      کلید تنظیم‌شده در تنظیمات، جای این کلید را گرفته است.
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="default">
                <Info className="h-4 w-4" />
                <AlertTitle>متغیر محیطی تنظیم نشده است</AlertTitle>
                <AlertDescription>
                  The{" "}
                  <code className="font-mono bg-gray-100 dark:bg-gray-800 px-1 rounded text-xs">
                    {envVarName}
                  </code>{" "}
                  متغیر محیطی تنظیم نشده است.
                </AlertDescription>
              </Alert>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
              این کلید خارج از برنامه تنظیم می‌شود و تنها زمانی استفاده می‌شود که
              در بخش تنظیمات بالا کلیدی وجود نداشته باشد. برای تشخیص تغییرات،
              برنامه را دوباره راه‌اندازی کنید.
            </p>
          </AccordionContent>
        </AccordionItem>
      )}
    </Accordion>
  );
}
