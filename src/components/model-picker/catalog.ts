import type {
  LanguageModel,
  LanguageModelProvider,
  LocalModel,
} from "@/ipc/types";
import type { LargeLanguageModel, UserSettings } from "@/lib/schemas";
import {
  canUseCatalogProvider,
  isFreeOpenRouterModelName,
} from "@/lib/modelAvailability";
import { getEffectiveRecentModels } from "@/lib/recentModels";
import { MANAGED_PROVIDER_ID } from "@/shared/managed_models";
type Tier = { label: string; caption: string; min: number; max: number };
type RecentModelEntry =
  | { type: "cloud"; providerId: string; model: LanguageModel }
  | {
      type: "local";
      providerId: "ollama" | "lmstudio";
      model: LocalModel;
    };
const PRICE_TIERS: Tier[] = [
  {
    label: "ویژه",
    caption: "بیشترین توان و بیشترین هزینه",
    min: 6,
    max: Number.POSITIVE_INFINITY,
  },
  {
    label: "استاندارد",
    caption: "تعادل کیفیت و هزینه",
    min: 3,
    max: 5,
  },
  {
    label: "اقتصادی",
    caption: "به‌صرفه‌ترین انتخاب",
    min: Number.NEGATIVE_INFINITY,
    max: 2,
  },
];

function tierFor(dollarSigns: number | undefined): Tier {
  const ds = dollarSigns ?? Number.NEGATIVE_INFINITY;
  return (
    PRICE_TIERS.find((t) => ds >= t.min && ds <= t.max) ??
    PRICE_TIERS[PRICE_TIERS.length - 1]
  );
}

export interface ModelPickerCatalogInput {
  settings: Pick<UserSettings, "recentModels"> | null;
  selectedModel: LargeLanguageModel;
  modelsByProviders: Record<string, LanguageModel[]> | undefined;
  providers: LanguageModelProvider[] | undefined;
  isProviderSetup: (id: string) => boolean;
  loading: boolean;
  settingsLoading: boolean;
  modelsByProvidersError: Error | null;
  providersError: Error | null;
  hasProGatewayConnection: boolean;
  ollamaModels: LocalModel[];
  lmStudioModels: LocalModel[];
  ollamaLoading: boolean;
  lmStudioLoading: boolean;
  ollamaError: Error | null;
  lmStudioError: Error | null;
  localProvidersLoaded: { ollama: boolean; lmstudio: boolean };
}

/** Derive visible choices separately from persisted recent identities. */
export function buildModelPickerCatalog({
  settings,
  selectedModel,
  modelsByProviders,
  providers,
  isProviderSetup,
  loading,
  settingsLoading,
  modelsByProvidersError,
  providersError,
  hasProGatewayConnection,
  ollamaModels,
  lmStudioModels,
  ollamaLoading,
  lmStudioLoading,
  ollamaError,
  lmStudioError,
  localProvidersLoaded,
}: ModelPickerCatalogInput) {
  const providerEntries =
    !loading && modelsByProviders
      ? Object.entries(modelsByProviders).filter(
          ([providerId]) =>
            providerId !== "auto" && providerId !== MANAGED_PROVIDER_ID,
        )
      : [];
  const providersById = new Map<string, LanguageModelProvider>();
  for (const provider of providers ?? []) {
    if (!providersById.has(provider.id))
      providersById.set(provider.id, provider);
  }
  const availableProviderIds = new Set(
    [...providersById.values()]
      .filter((provider) =>
        canUseCatalogProvider({
          provider,
          configured: isProviderSetup(provider.id),
          proEnabled: hasProGatewayConnection,
          loading:
            settingsLoading ||
            loading ||
            Boolean(providersError || modelsByProvidersError),
        }),
      )
      .map((provider) => provider.id),
  );
  const isVisibleCatalogModel = (providerId: string, model: LanguageModel) =>
    availableProviderIds.has(providerId) &&
    !(
      hasProGatewayConnection &&
      providerId === "openrouter" &&
      isFreeOpenRouterModelName(model.apiName)
    );
  const isOtherProvider = (providerId: string) => {
    const provider = providersById.get(providerId);
    return provider?.secondary === true || provider?.type === "custom";
  };
  const primaryModelEntries = providerEntries
    .filter(([providerId]) => !isOtherProvider(providerId))
    .flatMap(([providerId, models], providerIndex) =>
      models.flatMap((model, modelIndex) => {
        if (!isVisibleCatalogModel(providerId, model)) {
          return [];
        }
        return [{ providerId, model, providerIndex, modelIndex }];
      }),
    )
    .sort((a, b) => {
      const aPrice = a.model.dollarSigns ?? Number.NEGATIVE_INFINITY;
      const bPrice = b.model.dollarSigns ?? Number.NEGATIVE_INFINITY;
      if (aPrice !== bPrice) {
        return bPrice - aPrice;
      }
      if (a.providerIndex !== b.providerIndex) {
        return a.providerIndex - b.providerIndex;
      }
      return a.modelIndex - b.modelIndex;
    });
  const otherProviderEntries = providerEntries
    .filter(([providerId]) => isOtherProvider(providerId))
    .map(
      ([providerId, models]) =>
        [
          providerId,
          models.filter((model) => isVisibleCatalogModel(providerId, model)),
        ] as [string, LanguageModel[]],
    )
    .filter(([, models]) => models.length > 0);

  const effectiveRecentModels = getEffectiveRecentModels(
    settings?.recentModels,
    {
      provider: selectedModel.provider,
      name: selectedModel.name,
      ...(selectedModel.customModelId !== undefined
        ? { customModelId: selectedModel.customModelId }
        : {}),
    },
  );
  const localProviders = {
    ollama: {
      models: ollamaModels,
      loaded: localProvidersLoaded.ollama,
      loading: ollamaLoading,
      error: ollamaError,
    },
    lmstudio: {
      models: lmStudioModels,
      loaded: localProvidersLoaded.lmstudio,
      loading: lmStudioLoading,
      error: lmStudioError,
    },
  };
  const recentModelEntries = effectiveRecentModels.flatMap<RecentModelEntry>(
    (recentModel) => {
      if (
        recentModel.provider === "ollama" ||
        recentModel.provider === "lmstudio"
      ) {
        const local = localProviders[recentModel.provider];
        if (local.error || local.loading || !local.loaded) return [];
        const model = local.models.find(
          (candidate) => candidate.modelName === recentModel.name,
        );
        return model
          ? [{ type: "local", providerId: recentModel.provider, model }]
          : [];
      }

      const model = modelsByProviders?.[recentModel.provider]?.find(
        (candidate) =>
          isVisibleCatalogModel(recentModel.provider, candidate) &&
          (recentModel.customModelId
            ? candidate.type === "custom" &&
              candidate.id === recentModel.customModelId
            : candidate.apiName === recentModel.name),
      );
      return model
        ? [
            {
              type: "cloud" as const,
              providerId: recentModel.provider,
              model,
            },
          ]
        : [];
    },
  );
  const recentModelsWithoutStaleEntries = effectiveRecentModels.filter(
    (recentModel) => {
      if (
        recentModel.provider === "ollama" ||
        recentModel.provider === "lmstudio"
      ) {
        const local = localProviders[recentModel.provider];
        return (
          Boolean(local.error) ||
          !local.loaded ||
          local.models.some(
            (candidate) => candidate.modelName === recentModel.name,
          )
        );
      }
      if (loading || modelsByProvidersError || providersError) {
        return true;
      }
      if (recentModel.customModelId === undefined) {
        // The successful query can still contain the bundled fallback catalog,
        // which is intentionally smaller than the remote catalog. Keep
        // unresolved built-in identities persisted and merely omit their rows.
        return true;
      }
      return (modelsByProviders?.[recentModel.provider] ?? []).some(
        (candidate) =>
          candidate.type === "custom" &&
          candidate.id === recentModel.customModelId,
      );
    },
  );
  const normalizedRecentModels = recentModelsWithoutStaleEntries.map(
    (recentModel) => {
      if (recentModel.customModelId !== undefined) {
        return recentModel;
      }
      const resolvedModel = modelsByProviders?.[recentModel.provider]?.find(
        (candidate) => candidate.apiName === recentModel.name,
      );
      return resolvedModel?.type === "custom" && resolvedModel.id !== undefined
        ? { ...recentModel, customModelId: resolvedModel.id }
        : recentModel;
    },
  );
  const cloudCatalogGroups = PRICE_TIERS.map((tier) => ({
    tier,
    entries: primaryModelEntries
      .filter((entry) => tierFor(entry.model.dollarSigns) === tier)
      .sort(
        (a, b) =>
          (a.providerId === "openai" ? 0 : 1) -
          (b.providerId === "openai" ? 0 : 1),
      ),
  })).filter((group) => group.entries.length > 0);
  const hasCloudCatalogEntries =
    cloudCatalogGroups.length > 0 || otherProviderEntries.length > 0;
  const cloudCatalogError = modelsByProvidersError ?? providersError;

  return {
    cloudCatalogGroups,
    otherProviderEntries,
    recentModelEntries,
    normalizedRecentModels,
    isVisibleCatalogModel,
    hasCloudCatalogEntries,
    cloudCatalogError,
  };
}
