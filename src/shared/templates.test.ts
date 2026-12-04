import { describe, expect, it } from "vitest";
import { localTemplateTranslationKeys, localTemplatesData } from "./templates";

describe("local template translations", () => {
  it("provides localized copy keys for every bundled template", () => {
    expect(Object.keys(localTemplateTranslationKeys).sort()).toEqual(
      localTemplatesData.map((template) => template.id).sort(),
    );
  });

  it("uses the official Next.js example without cloning the monorepo", () => {
    const next = localTemplatesData.find((template) => template.id === "next");
    expect(next?.githubUrl).toBe("https://github.com/vercel/next.js");
    expect(next?.githubSubdirectory).toBe("examples/hello-world");
  });

  it("provides separate bundled React and Express starters", () => {
    expect(
      localTemplatesData.find((template) => template.id === "react"),
    ).toMatchObject({
      title: "React TypeScript (Vite)",
      isOfficial: true,
    });
    expect(
      localTemplatesData.find((template) => template.id === "express"),
    ).toMatchObject({
      title: "Express.js Starter",
      isOfficial: true,
    });
  });

  it("uses official JavaScript starters from Vite", () => {
    expect(localTemplatesData).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "vite-react-js",
          githubUrl: "https://github.com/vitejs/vite",
          githubSubdirectory: "packages/create-vite/template-react",
          isOfficial: true,
        }),
        expect.objectContaining({
          id: "vite-vue-js",
          githubUrl: "https://github.com/vitejs/vite",
          githubSubdirectory: "packages/create-vite/template-vue",
          isOfficial: true,
        }),
      ]),
    );
    expect(localTemplatesData.map((template) => template.id)).not.toEqual(
      expect.arrayContaining(["react-vite-nitro", "portal-mini-store"]),
    );
  });
});
