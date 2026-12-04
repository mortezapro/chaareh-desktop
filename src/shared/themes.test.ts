import { describe, expect, it } from "vitest";
import { themesData } from "./themes";

describe("built-in themes", () => {
  it("includes the supported design-system templates", () => {
    const materialTheme = themesData.find((theme) => theme.id === "material-3");
    const fluentTheme = themesData.find((theme) => theme.id === "fluent-2");

    expect(materialTheme?.prompt).toContain("Material 3");
    expect(materialTheme?.prompt).toContain("<theme>");
    expect(fluentTheme?.prompt).toContain("Fluent UI React");
    expect(fluentTheme?.prompt).toContain("<theme>");

    expect(themesData.map((theme) => theme.id)).toEqual(
      expect.arrayContaining([
        "apple-hig",
        "carbon",
        "ant-design",
        "atlassian",
        "lightning",
        "adobe-spectrum",
        "primer",
      ]),
    );
    expect(themesData.every((theme) => theme.prompt.includes("<theme>"))).toBe(
      true,
    );
  });
});
