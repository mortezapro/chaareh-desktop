import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import {
  closeEditorTabAtom,
  closeOtherEditorTabsAtom,
  editorTabsByAppAtom,
  openEditorTabAtom,
  recentlyClosedEditorTabsByAppAtom,
} from "./editorWorkspaceAtoms";

describe("editor workspace tabs", () => {
  it("keeps independent tab lists for each app", () => {
    const store = createStore();
    store.set(openEditorTabAtom, { appId: 1, path: "src/a.ts" });
    store.set(openEditorTabAtom, { appId: 2, path: "src/b.ts" });
    store.set(openEditorTabAtom, { appId: 1, path: "src/c.ts" });
    expect(
      store
        .get(editorTabsByAppAtom)
        .get(1)
        ?.map((tab) => tab.path),
    ).toEqual(["src/a.ts", "src/c.ts"]);
    expect(
      store
        .get(editorTabsByAppAtom)
        .get(2)
        ?.map((tab) => tab.path),
    ).toEqual(["src/b.ts"]);
  });

  it("tracks closed tabs and closes sibling tabs", () => {
    const store = createStore();
    for (const path of ["a.ts", "b.ts", "c.ts"])
      store.set(openEditorTabAtom, { appId: 1, path });
    store.set(closeEditorTabAtom, { appId: 1, path: "b.ts" });
    expect(store.get(recentlyClosedEditorTabsByAppAtom).get(1)?.[0]).toBe(
      "b.ts",
    );
    store.set(closeOtherEditorTabsAtom, { appId: 1, path: "a.ts" });
    expect(store.get(editorTabsByAppAtom).get(1)).toEqual([
      { path: "a.ts", pinned: false },
    ]);
  });
});
