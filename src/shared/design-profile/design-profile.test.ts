import { describe, expect, it } from "vitest";
import { ProjectDesignProfileSchema } from "./schema";
import { migrateLegacyThemeId, profileToLegacyThemeId } from "./migrations";
import { compileDesignProfilePrompt } from "./prompt-compiler";
import { recommendDesignProfiles } from "./recommendations";

describe("ProjectDesignProfile", () => {
  it("validates a versioned profile and limits secondary influences", () => {
    expect(
      ProjectDesignProfileSchema.safeParse({
        schemaVersion: 1,
        designSystemId: "material-3",
        designSystemVersion: "1",
        appearance: "dark",
        personality: "friendly",
        fidelity: "balanced",
        influenceIds: ["primer"],
        customThemeId: null,
      }).success,
    ).toBe(true);
    expect(
      ProjectDesignProfileSchema.safeParse({
        schemaVersion: 1,
        designSystemId: "material-3",
        designSystemVersion: "1",
        appearance: "dark",
        personality: "friendly",
        fidelity: "balanced",
        influenceIds: ["primer", "carbon", "fluent-2"],
        customThemeId: null,
      }).success,
    ).toBe(false);
  });

  it("migrates Material Dark into Material plus dark appearance", () => {
    expect(migrateLegacyThemeId("material-3-dark")).toMatchObject({
      designSystemId: "material-3",
      appearance: "dark",
    });
  });

  it("round-trips custom theme compatibility ids", () => {
    const profile = migrateLegacyThemeId("custom:12");
    expect(profile.customThemeId).toBe(12);
    expect(profileToLegacyThemeId(profile)).toBe("custom:12");
  });

  it("compiles one English theme envelope in deterministic section order", () => {
    const prompt = compileDesignProfilePrompt(migrateLegacyThemeId("carbon"));
    expect(prompt.match(/<theme>/g)).toHaveLength(1);
    expect(prompt.match(/<\/theme>/g)).toHaveLength(1);
    expect(prompt.indexOf("Primary design system")).toBeLessThan(
      prompt.indexOf("Appearance"),
    );
    expect(prompt.indexOf("Accessibility")).toBeLessThan(
      prompt.indexOf("Responsiveness"),
    );
  });

  it("recommends deterministic Persian-labelled choices", () => {
    const results = recommendDesignProfiles({
      projectType: "CRM",
      description: "مدیریت مشتریان",
    });
    expect(results.map((item) => item.designSystemId)).toEqual([
      "lightning",
      "fluent-2",
      "carbon",
    ]);
    expect(results[0].isCharehPick).toBe(true);
    expect(results[0].reasonFa).toContain("فروش");
  });
});
