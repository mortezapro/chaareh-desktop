import { z } from "zod";

export const SecretSchema = z.object({
  value: z.string(),
  encryptionType: z.enum(["electron-safe-storage", "plaintext"]).optional(),
});
export type Secret = z.infer<typeof SecretSchema>;

/**
 * Zod schema for chat summary objects returned by the get-chats IPC
 */
export const ChatSummarySchema = z.object({
  id: z.number(),
  appId: z.number(),
  title: z.string().nullable(),
  createdAt: z.date(),
  chatMode: z.enum(["build", "ask", "local-agent", "plan"]).nullable(),
  isFavorite: z.boolean(),
});

/**
 * Type derived from the ChatSummarySchema
 */
export type ChatSummary = z.infer<typeof ChatSummarySchema>;

/**
 * Zod schema for an array of chat summaries
 */
export const ChatSummariesSchema = z.array(ChatSummarySchema);

/**
 * Zod schema for chat search result objects returned by the search-chats IPC
 */
export const ChatSearchResultSchema = z.object({
  id: z.number(),
  appId: z.number(),
  title: z.string().nullable(),
  createdAt: z.date(),
  matchedMessageContent: z.string().nullable(),
});

/**
 * Type derived from the ChatSearchResultSchema
 */
export type ChatSearchResult = z.infer<typeof ChatSearchResultSchema>;

export const ChatSearchResultsSchema = z.array(ChatSearchResultSchema);

// Zod schema for app search result objects returned by the search-app IPC
export const AppSearchResultSchema = z.object({
  id: z.number(),
  name: z.string(),
  createdAt: z.date(),
  matchedChatTitle: z.string().nullable(),
  matchedChatMessage: z.string().nullable(),
});

// Type derived from AppSearchResultSchema
export type AppSearchResult = z.infer<typeof AppSearchResultSchema>;

export const AppSearchResultsSchema = z.array(AppSearchResultSchema);

const providers = [
  "openai",
  "anthropic",
  "google",
  "vertex",
  "openrouter",
  "ollama",
  "lmstudio",
  "azure",
  "xai",
  "bedrock",
  "minimax",
] as const;

export const cloudProviders = providers.filter(
  (provider) => provider !== "ollama" && provider !== "lmstudio",
);

/**
 * Zod schema for large language model configuration
 */
export const LargeLanguageModelSchema = z.object({
  name: z.string(),
  provider: z.string(),
  customModelId: z.number().optional(),
});

/**
 * Type derived from the LargeLanguageModelSchema
 */
export type LargeLanguageModel = z.infer<typeof LargeLanguageModelSchema>;

export const EffortLevelSchema = z.string().trim().min(1);

export const ModelSelectionSchema = LargeLanguageModelSchema.extend({
  effortLevel: EffortLevelSchema,
});

export type ModelSelection = z.infer<typeof ModelSelectionSchema>;

/**
 * Zod schema for provider settings
 * Regular providers use only apiKey. Vertex has additional optional fields.
 */
export const RegularProviderSettingSchema = z.object({
  apiKey: SecretSchema.optional(),
});

export const AzureProviderSettingSchema = z.object({
  apiKey: SecretSchema.optional(),
  resourceName: z.string().optional(),
});

export const VertexProviderSettingSchema = z.object({
  // We make this undefined so that it makes existing callsites easier.
  apiKey: z.undefined(),
  projectId: z.string().optional(),
  location: z.string().optional(),
  serviceAccountKey: SecretSchema.optional(),
});

export const ProviderSettingSchema = z.union([
  // Must use more specific type first!
  // Zod uses the first type that matches.
  //
  // We use passthrough as a hack because Azure and Vertex
  // will match together since their required fields overlap.
  //
  // In addition, there may be future provider settings that
  // we may want to preserve (e.g. user downgrades to older version)
  // so doing passthrough keeps these extra fields.
  AzureProviderSettingSchema.passthrough(),
  VertexProviderSettingSchema.passthrough(),
  RegularProviderSettingSchema.passthrough(),
]);

/**
 * Type derived from the ProviderSettingSchema
 */
export type ProviderSetting = z.infer<typeof ProviderSettingSchema>;
export type RegularProviderSetting = z.infer<
  typeof RegularProviderSettingSchema
>;
export type AzureProviderSetting = z.infer<typeof AzureProviderSettingSchema>;
export type VertexProviderSetting = z.infer<typeof VertexProviderSettingSchema>;

export const RuntimeModeSchema = z.enum(["web-sandbox", "local-node", "unset"]);
export type RuntimeMode = z.infer<typeof RuntimeModeSchema>;

export const RuntimeMode2Schema = z.enum(["host", "docker", "cloud"]);
export type RuntimeMode2 = z.infer<typeof RuntimeMode2Schema>;

/**
 * Chat modes that can be stored in settings (includes deprecated values for backwards compat)
 */
export const StoredChatModeSchema = z.enum([
  "build",
  "ask",
  "agent", // DEPRECATED: converted to "build" on read
  "local-agent",
  "plan",
]);
export type StoredChatMode = z.infer<typeof StoredChatModeSchema>;

/**
 * Active chat modes (excludes deprecated values)
 */
export const ChatModeSchema = z.enum(["build", "ask", "local-agent", "plan"]);
export type ChatMode = z.infer<typeof ChatModeSchema>;

/**
 * Modes that stream through the native tool-calling path rather than injecting
 * full codebases into the prompt. Every current ChatMode is tool-backed. The
 * shared predicate intentionally leaves compatibility branches easy to remove
 * once stored legacy responses and actions no longer need migration support.
 * Keep this in sync with the chat-stream and token-count handlers.
 */
export function isLocalAgentBackedMode(mode: ChatMode | undefined): boolean {
  return (
    mode === "build" ||
    mode === "local-agent" ||
    mode === "ask" ||
    mode === "plan"
  );
}

export const GitHubSecretsSchema = z.object({
  accessToken: SecretSchema.nullable(),
});
export type GitHubSecrets = z.infer<typeof GitHubSecretsSchema>;

export const GithubUserSchema = z.object({
  email: z.string(),
});
export type GithubUser = z.infer<typeof GithubUserSchema>;

/**
 * The admin account on a server چاره set up itself.
 *
 * Its own shape rather than fields on the instance below, because it is a
 * fact about a machine چاره built rather than about the Coolify چاره talks
 * to. Usually the same server; not always.
 */
export const CoolifyAdminSchema = z.object({
  email: z.string(),
  /**
   * Optional only because it can become unreadable, never because it was not
   * written: a keychain that cannot open it leaves the account behind without
   * it. Required here instead would make the account itself vanish, and the
   * ciphertext on disk has nowhere to be put back into once it has.
   */
  password: SecretSchema.optional(),
  /**
   * The address of the server this account opens.
   *
   * There are two addresses stored, and they are usually the same one. This
   * is the machine چاره installed Coolify on. `instanceUrl` on the object
   * below is the Coolify چاره is currently talking to.
   *
   * They come apart in one case. Coolify has no API for making API tokens, so
   * چاره mints one through a workaround, and that workaround can fail. The
   * install still succeeded, so the finished screen hands over this account
   * and says to make a token by hand — and the next screen offers the token
   * form with this address already filled in. Someone who instead points that
   * form at a different Coolify they already had ends up with this account
   * for one server and a token for another.
   *
   * Keeping the address next to the account is what lets the panel put each
   * secret under the server it actually opens. One address over both would
   * have to pick, and picking wrong shows this password under the other
   * server's name, which reads as a way into it and is not one.
   */
  instanceUrl: z.string(),
});

/**
 * A Coolify instance چاره can deploy to.
 *
 * One object rather than two loose fields: the address and the token are only
 * useful together, and neither says anything on its own. Which app deploys
 * where lives in the coolify_app_connections table, not here — this is the
 * instance, and it is instance-wide.
 */
export const CoolifySchema = z.object({
  instanceUrl: z.string().optional(),
  accessToken: SecretSchema.optional(),
  /**
   * The admin account on a server چاره set up itself.
   *
   * Kept because چاره invented this password on the user's behalf, for their
   * own machine — showing it once and forgetting it leaves them locked out of
   * a server they own. Encrypted like the token, and like the token it
   * reaches the renderer whenever settings are read, not only when the panel
   * asks to show it.
   *
   * One object rather than three fields, because they are only ever
   * meaningful together: an account without the address it opens is a
   * password for nothing, and they are written and forgotten at once.
   */
  admin: CoolifyAdminSchema.optional(),
});
export type Coolify = z.infer<typeof CoolifySchema>;

/**
 * Every field of a Coolify, named and empty.
 *
 * writeSettings reads an absent key as a field some consumer read could not
 * decrypt and hands the stored ciphertext back, so forgetting an instance by
 * writing an empty object returns the token instead of clearing it. Only a
 * key that is present and undefined reads as a deliberate clear.
 *
 * Typed so that a field added to CoolifySchema later fails to compile until
 * it is named here too, which is what an empty object was reaching for.
 *
 * Built fresh each call rather than shared. writeSettings merges one level
 * deep and then edits what it merged by path, so a single object handed to it
 * is the object it edits — and one kept at module scope would carry another
 * write's edits into every sign-out after it.
 */
export function forgottenCoolify(): {
  [K in keyof Required<Coolify>]: undefined;
} {
  return {
    instanceUrl: undefined,
    accessToken: undefined,
    admin: undefined,
  };
}

export const NeonSchema = z.object({
  accessToken: SecretSchema.optional(),
  refreshToken: SecretSchema.optional(),
  expiresIn: z.number().optional(),
  tokenTimestamp: z.number().optional(),
});
export type Neon = z.infer<typeof NeonSchema>;

// IMPORTANT: Do NOT add any new experiments here. Instead, add them to BaseUserSettingsFields.
// It's hard to turn experiments on by default when you put them in
// ExperimentsSchema.
export const ExperimentsSchema = z.object({
  enableCloudSandbox: z.boolean().optional(),
  //////////////////////////////////////////////////////////////////////////////
  // Deprecated experiments
  //////////////////////////////////////////////////////////////////////////////
  enableLocalAgent: z.boolean().describe("DEPRECATED").optional(),
  enableFileEditing: z.boolean().describe("DEPRECATED").optional(),
  // do NOT read off these property, instead use BaseUserSettingsFields#enableSandboxScriptExecution
  enableSandboxScriptExecution: z.boolean("DEPRECATED").optional(),
});
export type Experiments = z.infer<typeof ExperimentsSchema>;

export const CharehProBudgetSchema = z.object({
  budgetResetAt: z.string(),
  maxBudget: z.number(),
});
export type charehProBudget = z.infer<typeof CharehProBudgetSchema>;

export const GlobPathSchema = z.object({
  globPath: z.string(),
});

export type GlobPath = z.infer<typeof GlobPathSchema>;

export const AppChatContextSchema = z.object({
  contextPaths: z.array(GlobPathSchema),
  smartContextAutoIncludes: z.array(GlobPathSchema),
  excludePaths: z.array(GlobPathSchema).optional(),
});
export type AppChatContext = z.infer<typeof AppChatContextSchema>;

export type ContextPathResult = GlobPath & {
  files: number;
  tokens: number;
};

export type ContextPathResults = {
  contextPaths: ContextPathResult[];
  smartContextAutoIncludes: ContextPathResult[];
  excludePaths: ContextPathResult[];
};

export const LanguageSchema = z.enum(["fa", "en"]);
export type Language = z.infer<typeof LanguageSchema>;

export const DeviceModeSchema = z.enum(["desktop", "tablet", "mobile"]);
export type DeviceMode = z.infer<typeof DeviceModeSchema>;

export const SmartContextModeSchema = z.enum([
  "balanced",
  "conservative",
  "deep",
]);
export type SmartContextMode = z.infer<typeof SmartContextModeSchema>;

export const AgentToolConsentSchema = z.enum(["ask", "always", "never"]);
export type AgentToolConsent = z.infer<typeof AgentToolConsentSchema>;

// The kinds of TypeScript utility process the scheduler can run.
export const TypeScriptUtilityProcessKindSchema = z.enum([
  "code-explorer",
  "tsc",
]);
export type TypeScriptUtilityProcessKind = z.infer<
  typeof TypeScriptUtilityProcessKindSchema
>;

// What the main process was doing when a performance snapshot was taken.
export const PerformanceActivitySchema = z.object({
  activeStreams: z.number(),
  runningApps: z.number(),
  extractCodebase: z.boolean(),
  tsUtilityProcess: TypeScriptUtilityProcessKindSchema.nullable(),
});

// Performance snapshot written by the performance monitor every 30s. Also
// used to parse the snapshot embedded in renderer crash records.
export const LastKnownPerformanceSchema = z.object({
  timestamp: z.number(),
  memoryUsageMB: z.number(),
  cpuUsagePercent: z.number().optional(),
  systemMemoryUsageMB: z.number().optional(),
  systemMemoryTotalMB: z.number().optional(),
  systemCpuPercent: z.number().optional(),
  // Capacity of the volume holding the user data directory. diskUsedMB counts
  // every allocated block; diskAvailableMB excludes space the platform holds
  // back (root reserve, quota), so the two need not sum to diskTotalMB.
  diskTotalMB: z.number().optional(),
  diskUsedMB: z.number().optional(),
  diskAvailableMB: z.number().optional(),
  // Main process V8 heap, from v8.getHeapStatistics().
  heapUsedMB: z.number().optional(),
  heapLimitMB: z.number().optional(),
  // Working set per Electron process type (browser, tab, gpu, utility).
  processWorkingSetsMB: z.record(z.string(), z.number()).optional(),
  // What was running at this snapshot.
  activity: PerformanceActivitySchema.optional(),
  // Session highs. peakRssMB is exact (kernel tracked); the rest are
  // maxima over 30s samples and can miss short spikes.
  peakHeapUsedMB: z.number().optional(),
  peakHeapPct: z.number().optional(),
  peakRssMB: z.number().optional(),
  peakProcessWorkingSetsMB: z.record(z.string(), z.number()).optional(),
  // What was running when a main process peak (heap, RSS) was last set,
  // and when. The per-type working set peaks above are not stamped; they
  // can come from different moments than this pair.
  peakActivity: PerformanceActivitySchema.optional(),
  peakTimestamp: z.number().optional(),
});

/**
 * Base fields shared between StoredUserSettings and UserSettings
 */
const BaseUserSettingsFields = {
  ////////////////////////////////
  // E2E TESTING ONLY.
  ////////////////////////////////
  isTestMode: z.boolean().optional(),

  ////////////////////////////////
  // DEPRECATED.
  ////////////////////////////////
  enableProSaverMode: z.boolean().optional(),
  charehProBudget: CharehProBudgetSchema.optional(),
  runtimeMode: RuntimeModeSchema.optional(),

  ////////////////////////////////
  // ACTIVE FIELDS.
  ////////////////////////////////
  selectedModel: LargeLanguageModelSchema,
  providerSettings: z.record(z.string(), ProviderSettingSchema),
  agentToolConsents: z.record(z.string(), AgentToolConsentSchema).optional(),
  githubUser: GithubUserSchema.optional(),
  githubAccessToken: SecretSchema.optional(),
  vercelAccessToken: SecretSchema.optional(),
  coolify: CoolifySchema.optional(),
  neon: NeonSchema.optional(),
  autoApproveChanges: z.boolean().optional(),
  telemetryConsent: z.enum(["opted_in", "opted_out", "unset"]).optional(),
  trainingDataConsent: z.enum(["opted_in", "opted_out", "unset"]).optional(),
  trainingDataConsentVersion: z.string().optional(),
  telemetryUserId: z.string().optional(),
  hasRunBefore: z.boolean().optional(),
  // Legacy values are retained during the transition so older settings files
  // continue to load. They no longer control feature availability.
  enablecharehPro: z.boolean().optional(),
  enableProLazyEditsMode: z.boolean().optional(),
  proLazyEditsMode: z.enum(["off", "v1", "v2"]).optional(),
  enableProSmartFilesContextMode: z.boolean().optional(),
  enableProWebSearch: z.boolean().optional(),
  proSmartContextOption: SmartContextModeSchema.optional(),
  experiments: ExperimentsSchema.optional(),
  lastShownReleaseNotesVersion: z.string().optional(),
  maxChatTurnsInContext: z.number().optional(),
  maxToolCallSteps: z.number().optional(),
  modelEffortPreferences: z.record(z.string(), EffortLevelSchema).optional(),
  recentModels: z.array(LargeLanguageModelSchema).optional(),
  smartFilesContextEnabled: z.boolean().optional(),
  smartContextOption: SmartContextModeSchema.optional(),
  selectedTemplateId: z.string(),
  selectedThemeId: z.string().optional(),
  autoApproveNonSchemaSql: z.boolean().optional(),
  autoApproveSafeMcpTools: z.boolean().optional(),
  acceptedCommunityCode: z.boolean().optional(),
  language: LanguageSchema.optional(),
  previewDeviceMode: DeviceModeSchema.optional(),

  enableAppBlueprint: z.boolean().optional(),
  // When enabled, newly created apps opt into the AI E2E testing feature by
  // default (their `testing_enabled` column is seeded to true at creation).
  enableTestingForNewApps: z.boolean().optional(),
  // Test run modes chosen in the Tests panel. Persisted so both the panel's
  // Run button and the agent's run_tests tool share the same headed/serial/
  // slow-motion preference. Default (unset) is headless + serial + full speed.
  testHeaded: z.boolean().optional(),
  testParallel: z.boolean().optional(),
  testSlowMo: z.boolean().optional(),
  autoExpandPreviewPanel: z.boolean().optional(),
  enableChatEventNotifications: z.boolean().optional(),
  blockUnsafeNpmPackages: z.boolean().optional(),
  enablePnpmMinimumReleaseAgeWarning: z.boolean().optional(),
  hidePnpmMinimumReleaseAgeWarning: z.boolean().optional(),
  enableSandboxScriptExecution: z.boolean().optional(),
  enableMcpToolSearch: z.boolean().optional(),
  enableCodeExplorer: z.boolean().optional(),
  runTypeScriptForWholeProject: z.boolean().optional(),
  enableMultiWindow: z.boolean().optional(),
  enableExplorerSubagent: z.boolean().optional(),
  enableAutoReview: z.boolean().optional(),
  enableReviewButton: z.boolean().optional(),
  enableImplementerSubagent: z.boolean().optional(),
  enableAdvancedSubagents: z.boolean().optional(),
  autoFixReviewIssues: z.boolean().optional(),
  // Deploying to a server the user runs themselves, through Coolify. Off
  // unless explicitly turned on: the integration is early, undocumented and
  // still changing, and with it off the Publish panel keeps the Vercel card
  // it has always had.
  enableOwnServerDeployment: z.boolean().optional(),
  enableTestRunInPreview: z.boolean().optional(),
  enableAutoUpdate: z.boolean(),
  runtimeMode2: RuntimeMode2Schema.optional(),
  customNodePath: z.string().optional().nullable(),
  nodeRuntimePreference: z.enum(["system", "managed"]).optional(),
  disablePreviewNodeAutoInstall: z.boolean().optional(),
  customAppsFolder: z.string().optional().nullable(),
  isRunning: z.boolean().optional(),
  lastKnownPerformance: LastKnownPerformanceSchema.optional(),
  enableContextCompaction: z.boolean().optional(),
  skipNotificationBanner: z.boolean().optional(),
  previewIdleTimeoutPolicy: z.enum(["default", "never"]).optional(),
};

/**
 * Zod schema for stored user settings (includes deprecated values for backwards compat).
 * This is what gets written to/read from the JSON file.
 */
export const StoredUserSettingsSchema = z
  .object({
    ...BaseUserSettingsFields,
    // Deprecated: effort is now selected per model.
    thinkingBudget: z.enum(["low", "medium", "high"]).optional(),
    // Use StoredChatModeSchema to allow deprecated "agent" value
    selectedChatMode: StoredChatModeSchema.optional(),
    defaultChatMode: StoredChatModeSchema.optional(),
    // Deprecated: renamed to enableChatEventNotifications
    enableChatCompletionNotifications: z.boolean().optional(),
    // Deprecated: چاره always uses the bundled Dugite Git backend.
    enableNativeGit: z.boolean().optional(),
    // Deprecated: Problems checks are manual-only.
    enableAutoFixProblems: z.boolean().optional(),
  })
  // Allow unknown properties to pass through (e.g. future settings
  // that should be preserved if user downgrades to an older version)
  .passthrough();

/**
 * Type derived from the StoredUserSettingsSchema
 */
export type StoredUserSettings = z.infer<typeof StoredUserSettingsSchema>;

/**
 * Zod schema for active user settings (excludes deprecated values).
 * This is what the application uses at runtime.
 */
export const UserSettingsSchema = z
  .object({
    ...BaseUserSettingsFields,
    // Use ChatModeSchema which excludes deprecated "agent" value
    selectedChatMode: ChatModeSchema.optional(),
    defaultChatMode: ChatModeSchema.optional(),
  })
  // Allow unknown properties to pass through (e.g. future settings
  // that should be preserved if user downgrades to an older version)
  .passthrough();

/**
 * Type derived from the UserSettingsSchema
 */
export type UserSettings = z.infer<typeof UserSettingsSchema>;

/**
 * Migrates a stored chat mode to an active chat mode.
 * Converts deprecated "agent" mode to "build".
 */
export function migrateStoredChatMode(
  mode: StoredChatMode | undefined,
): ChatMode | undefined {
  if (mode === "agent") {
    return "build";
  }
  return mode;
}

/**
 * Migrates stored settings to active settings.
 * Applies necessary transformations for deprecated values.
 */
export function migrateStoredSettings(
  stored: StoredUserSettings,
): UserSettings {
  const activeSettings = { ...stored };
  delete activeSettings.zoomLevel;
  delete activeSettings.releaseChannel;
  delete activeSettings.enableNativeGit;
  delete activeSettings.enableAutoFixProblems;
  delete activeSettings.thinkingBudget;
  delete activeSettings.supabase;
  delete activeSettings.neon;
  if (stored.agentToolConsents) {
    const agentToolConsents = { ...stored.agentToolConsents };
    if (
      agentToolConsents.reinstall_and_restart_app === undefined &&
      agentToolConsents.rebuild_app !== undefined
    ) {
      agentToolConsents.reinstall_and_restart_app =
        agentToolConsents.rebuild_app;
    }
    delete agentToolConsents.rebuild_app;
    activeSettings.agentToolConsents = agentToolConsents;
  }

  return {
    ...activeSettings,
    selectedChatMode: migrateStoredChatMode(stored.selectedChatMode),
    defaultChatMode: migrateStoredChatMode(stored.defaultChatMode),
    enableChatEventNotifications:
      stored.enableChatEventNotifications ??
      stored.enableChatCompletionNotifications,
    enableAppBlueprint: stored.enableAppBlueprint ?? true,
  };
}

type PnpmMinimumReleaseAgeWarningSettings = Pick<
  UserSettings,
  "enablePnpmMinimumReleaseAgeWarning" | "hidePnpmMinimumReleaseAgeWarning"
>;

export function shouldShowPnpmMinimumReleaseAgeWarning(
  settings?: PnpmMinimumReleaseAgeWarningSettings | null,
): boolean {
  return Boolean(
    settings?.enablePnpmMinimumReleaseAgeWarning &&
    !settings.hidePnpmMinimumReleaseAgeWarning,
  );
}

/** @deprecated Compatibility export while callers migrate from Pro gating. */
export function ischarehProEnabled(_settings: UserSettings): boolean {
  return true;
}

/** @deprecated There is no longer a separate Chareh Pro key. */
export function hascharehProKey(_settings: UserSettings): boolean {
  return true;
}

/** @deprecated Agent mode is always available without a quota tier. */
export function isBasicAgentMode(_settings: UserSettings): boolean {
  return false;
}

/** @deprecated Lazy edits are no longer entitlement-gated. */
export function isTurboEditsV2Enabled(_settings: UserSettings): boolean {
  return true;
}

/**
 * Gets the fixed Agent default for new chats.
 */
export function getEffectiveDefaultChatMode(
  settings: UserSettings,
  envVars: Record<string, string | undefined>,
): ChatMode {
  void envVars;
  void settings;
  return "local-agent";
}

// Define interfaces for the props
export interface SecurityRisk {
  type: "warning" | "danger";
  title: string;
  description: string;
}

export interface FileChange {
  name: string;
  path: string;
  summary: string;
  type: "write" | "rename" | "delete";
  isServerFunction: boolean;
}

export interface CodeProposal {
  type: "code-proposal";
  title: string;
  securityRisks: SecurityRisk[];
  filesChanged: FileChange[];
  packagesAdded: string[];
  sqlQueries: SqlQuery[];
}

export type SuggestedAction =
  | RestartAppAction
  | SummarizeInNewChatAction
  | RefactorFileAction
  | WriteCodeProperlyAction
  | RebuildAction
  | RestartAction
  | RefreshAction
  | KeepGoingAction
  | AddTypeScriptAction;

export interface RestartAppAction {
  id: "restart-app";
}

export interface SummarizeInNewChatAction {
  id: "summarize-in-new-chat";
}

export interface WriteCodeProperlyAction {
  id: "write-code-properly";
}

export interface RefactorFileAction {
  id: "refactor-file";
  path: string;
}

export interface RebuildAction {
  id: "rebuild";
}

export interface RestartAction {
  id: "restart";
}

export interface RefreshAction {
  id: "refresh";
}

export interface AddTypeScriptAction {
  id: "add-typescript";
}

export interface KeepGoingAction {
  id: "keep-going";
}

export interface ActionProposal {
  type: "action-proposal";
  actions: SuggestedAction[];
}

export interface TipProposal {
  type: "tip-proposal";
  title: string;
  description: string;
}

export type Proposal = CodeProposal | ActionProposal | TipProposal;

export interface ProposalResult {
  proposal: Proposal;
  chatId: number;
  messageId: number;
}

export interface SqlQuery {
  content: string;
  description?: string;
}
