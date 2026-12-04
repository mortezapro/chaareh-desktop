import { getDesignSystem } from "./catalog";
import type { ProjectDesignProfile } from "./schema";

const appearanceRules = {
  system:
    "Respect the user's operating-system color preference and provide complete light and dark semantic tokens.",
  light:
    "Use a light appearance with accessible contrast and avoid washed-out surfaces.",
  dark: "Use a dark appearance with tonal surfaces; never rely on pure black or invert colors mechanically.",
  "high-contrast":
    "Use a high-contrast appearance, visible boundaries, and redundant non-color state cues.",
};
const personalityRules = {
  minimal: "Keep the visual personality minimal, calm, and deliberate.",
  enterprise:
    "Use a dependable enterprise personality with efficient information density.",
  friendly:
    "Use a friendly personality with approachable color, shape, and copy.",
  bold: "Use a bold personality with confident hierarchy and controlled emphasis.",
  luxury:
    "Use a refined luxury personality with generous rhythm and restrained accents.",
  playful:
    "Use a playful personality without compromising clarity or task completion.",
  developer:
    "Use a developer-focused personality with precise typography and data-rich controls.",
};
const fidelityRules = {
  inspired:
    "Treat the primary system as inspiration and adapt it to the product context.",
  balanced:
    "Follow the primary system closely while allowing justified product-specific adaptation.",
  strict:
    "Follow the primary system strictly; deviations require a functional or accessibility reason.",
};

function innerTheme(prompt: string) {
  return prompt
    .trim()
    .replace(/^<theme>\s*/i, "")
    .replace(/\s*<\/theme>$/i, "");
}

export function compileDesignProfilePrompt(
  profile: ProjectDesignProfile,
  customThemePrompt = "",
): string {
  const primary = getDesignSystem(
    profile.designSystemId,
    profile.designSystemVersion,
  );
  const influences = profile.influenceIds
    .map((id) => getDesignSystem(id))
    .filter(Boolean);
  const parts = [
    "<theme>",
    "# Project design profile",
    primary
      ? `## Primary design system: ${primary.name} v${primary.version}\n${innerTheme(primary.prompt)}`
      : "## Primary design system\nNo named primary system is selected; use coherent semantic tokens.",
    `## Appearance\n${appearanceRules[profile.appearance]}`,
    `## Visual personality\n${personalityRules[profile.personality]}`,
    `## Fidelity\n${fidelityRules[profile.fidelity]}`,
    influences.length
      ? `## Secondary influences\n${influences.map((entry) => `- ${entry!.name}: borrow only localized component ideas. The primary system wins every conflict.`).join("\n")}`
      : "## Secondary influences\nNone.",
    customThemePrompt
      ? `## Custom theme rules\n${innerTheme(customThemePrompt)}`
      : "## Custom theme rules\nNone.",
    "## Accessibility\nMeet WCAG AA contrast, preserve semantic markup and keyboard operation, expose visible focus, do not convey meaning through color alone, and respect reduced motion.",
    "## Responsiveness\nDesign mobile-first, preserve touch targets of at least 44px, and reflow content without hiding primary actions.",
    "## Forbidden\nNever mix competing design-system primitives indiscriminately. Never ship inaccessible contrast, unlabeled icon controls, decorative motion, or arbitrary one-off tokens.",
    "## Final agent checklist\nBefore finishing, verify token consistency, responsive layouts, RTL readiness, keyboard focus, all component states, and that the primary design system resolves every conflict.",
    "</theme>",
  ];
  return parts.join("\n\n");
}
