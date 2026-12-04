import { getDesignSystem } from "./catalog";
import type { ProjectDesignProfile } from "./schema";

export function getDesignPreviewTokens(profile: ProjectDesignProfile) {
  const base = getDesignSystem(profile.designSystemId)?.preview;
  const dark = profile.appearance === "dark";
  return {
    accent: base?.accent ?? "#7c3aed",
    surface: dark ? "#18181b" : (base?.surface ?? "#fafafa"),
    foreground: dark ? "#fafafa" : (base?.foreground ?? "#18181b"),
    radius:
      profile.personality === "friendly" || profile.personality === "playful"
        ? "16px"
        : base?.radius === "subtle"
          ? "2px"
          : "8px",
    gap:
      profile.personality === "luxury"
        ? "20px"
        : base?.density === "compact"
          ? "8px"
          : "12px",
  };
}
