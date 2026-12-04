import { describe, expect, it, vi } from "vitest";
import type * as Monaco from "monaco-editor";
import {
  configureEditorCompletions,
  getEditorSnippets,
} from "./editorCompletions";
import { getLanguage } from "@/utils/get_language";

describe("editor language support", () => {
  it.each([
    ["index.html", "html"],
    ["index.php", "php"],
    ["view.blade.php", "php"],
    ["app.js", "javascript"],
    ["app.mjs", "javascript"],
    ["App.jsx", "javascript"],
    ["App.tsx", "typescript"],
    ["App.vue", "html"],
    ["app.py", "python"],
  ])("detects %s", (path, language) =>
    expect(getLanguage(path)).toBe(language),
  );

  it.each([
    ["app.php", "Route::get"],
    ["view.blade.php", "@foreach"],
    ["App.jsx", "useState"],
    ["App.tsx", "component"],
    ["App.VUE", "v-model"],
    ["main.py", "def"],
    ["main.js", "function"],
  ])("provides snippets for %s", (path, label) => {
    expect(getEditorSnippets(path).some((item) => item.label === label)).toBe(
      true,
    );
  });

  it("keeps Blade suggestions separate from PHP and unknown files", () => {
    expect(
      getEditorSnippets("view.blade.php").every((item) =>
        item.detail.startsWith("Blade"),
      ),
    ).toBe(true);
    expect(getEditorSnippets("image.png")).toEqual([]);
  });

  it("registers once, scopes models, and replaces the Blade @ prefix", () => {
    const providers = new Map<
      string,
      Monaco.languages.CompletionItemProvider
    >();
    const register = vi.fn((id, provider) => providers.set(id, provider));
    const monaco = {
      languages: {
        typescript: {
          javascriptDefaults: { setCompilerOptions: vi.fn() },
          JsxEmit: { React: 2 },
          ScriptTarget: { ESNext: 99 },
        },
        registerCompletionItemProvider: register,
        CompletionItemKind: { Snippet: 27 },
        CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      },
    } as unknown as typeof Monaco;
    configureEditorCompletions(monaco);
    configureEditorCompletions(monaco);
    expect(register).toHaveBeenCalledTimes(5);
    const model = {
      uri: { path: "/app-1/views/home.blade.php" },
      getWordUntilPosition: () => ({
        word: "for",
        startColumn: 2,
        endColumn: 5,
      }),
      getLineContent: () => "@for",
    } as unknown as Monaco.editor.ITextModel;
    const provide = providers.get("php")!.provideCompletionItems;
    const result = provide(
      model,
      { lineNumber: 1, column: 5 } as Monaco.Position,
      {} as never,
      {} as never,
    ) as Monaco.languages.CompletionList;
    expect(
      result.suggestions.find((item) => item.label === "@foreach")?.range,
    ).toEqual({
      startLineNumber: 1,
      endLineNumber: 1,
      startColumn: 1,
      endColumn: 5,
    });
    const other = {
      ...model,
      uri: { path: "/chat.php" },
    } as Monaco.editor.ITextModel;
    expect(
      provide(
        other,
        { lineNumber: 1, column: 5 } as Monaco.Position,
        {} as never,
        {} as never,
      ),
    ).toEqual({ suggestions: [] });
  });
});
