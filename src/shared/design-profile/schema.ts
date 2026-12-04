import { z } from "zod";

export const DESIGN_APPEARANCES = [
  "system",
  "light",
  "dark",
  "high-contrast",
] as const;
export const DESIGN_PERSONALITIES = [
  "minimal",
  "enterprise",
  "friendly",
  "bold",
  "luxury",
  "playful",
  "developer",
] as const;
export const DESIGN_FIDELITIES = ["inspired", "balanced", "strict"] as const;

export const ProjectDesignProfileSchema = z
  .object({
    schemaVersion: z.literal(1),
    designSystemId: z.string().min(1).nullable(),
    designSystemVersion: z.string().min(1),
    appearance: z.enum(DESIGN_APPEARANCES),
    personality: z.enum(DESIGN_PERSONALITIES),
    fidelity: z.enum(DESIGN_FIDELITIES),
    influenceIds: z.array(z.string().min(1)).max(2),
    customThemeId: z.number().int().positive().nullable(),
  })
  .superRefine((profile, ctx) => {
    if (new Set(profile.influenceIds).size !== profile.influenceIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["influenceIds"],
        message: "Influence design systems must be unique",
      });
    }
    if (
      profile.designSystemId &&
      profile.influenceIds.includes(profile.designSystemId)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["influenceIds"],
        message: "The primary design system cannot also be an influence",
      });
    }
  });

export type ProjectDesignProfile = z.infer<typeof ProjectDesignProfileSchema>;

export const EMPTY_DESIGN_PROFILE: ProjectDesignProfile = {
  schemaVersion: 1,
  designSystemId: null,
  designSystemVersion: "1",
  appearance: "system",
  personality: "minimal",
  fidelity: "balanced",
  influenceIds: [],
  customThemeId: null,
};
