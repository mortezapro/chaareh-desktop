import {
  EMPTY_DESIGN_PROFILE,
  ProjectDesignProfileSchema,
  type ProjectDesignProfile,
} from "./schema";

export function migrateLegacyThemeId(
  themeId: string | null,
): ProjectDesignProfile {
  if (!themeId) return { ...EMPTY_DESIGN_PROFILE };
  if (themeId.startsWith("custom:")) {
    const customThemeId = Number(themeId.slice("custom:".length));
    return {
      ...EMPTY_DESIGN_PROFILE,
      customThemeId:
        Number.isInteger(customThemeId) && customThemeId > 0
          ? customThemeId
          : null,
    };
  }
  if (themeId === "material-3-dark") {
    return {
      ...EMPTY_DESIGN_PROFILE,
      designSystemId: "material-3",
      appearance: "dark",
      personality: "friendly",
    };
  }
  return {
    ...EMPTY_DESIGN_PROFILE,
    designSystemId: themeId,
    personality:
      themeId === "carbon" || themeId === "fluent-2" ? "enterprise" : "minimal",
  };
}

export function readDesignProfile(
  value: unknown,
  legacyThemeId: string | null,
): ProjectDesignProfile {
  const parsed = ProjectDesignProfileSchema.safeParse(value);
  return parsed.success ? parsed.data : migrateLegacyThemeId(legacyThemeId);
}

export function profileToLegacyThemeId(
  profile: ProjectDesignProfile,
): string | null {
  if (profile.customThemeId) return `custom:${profile.customThemeId}`;
  if (profile.designSystemId === "material-3" && profile.appearance === "dark")
    return "material-3-dark";
  return profile.designSystemId;
}
