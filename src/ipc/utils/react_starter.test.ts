import { expect, it } from "vitest";
import { reactStarterFiles } from "./react_starter";
it("ships a runnable React project rather than an Express server", () => {
  const manifest = JSON.parse(reactStarterFiles["package.json"]);
  expect(manifest.dependencies.react).toBeTruthy();
  expect(manifest.dependencies.express).toBeUndefined();
  expect(manifest.scripts.dev).toContain("vite");
  expect(reactStarterFiles["index.html"]).toContain("/src/main.tsx");
  expect(reactStarterFiles["src/main.tsx"]).toContain("createRoot");
  expect(reactStarterFiles[".gitignore"]).toContain("node_modules/");
  expect(reactStarterFiles["AI_RULES.md"]).toContain("NOT preinstalled");
  expect(reactStarterFiles["AI_RULES.md"]).toContain("src/App.tsx");
});
