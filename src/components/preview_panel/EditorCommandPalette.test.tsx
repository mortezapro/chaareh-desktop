import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { describe, expect, it } from "vitest";
import {
  recentlyClosedEditorTabsByAppAtom,
  editorTabsByAppAtom,
} from "@/atoms/editorWorkspaceAtoms";
import { selectedFileAtom } from "@/atoms/viewAtoms";
import { EditorCommandPalette } from "./EditorCommandPalette";

describe("EditorCommandPalette navigation", () => {
  it("reopens the latest existing closed file for the current project", () => {
    const store = createStore();
    store.set(
      recentlyClosedEditorTabsByAppAtom,
      new Map([
        [1, ["deleted.ts", "src/app.ts"]],
        [2, ["other.ts"]],
      ]),
    );
    render(
      <Provider store={store}>
        <EditorCommandPalette appId={1} files={["src/app.ts"]} />
      </Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(store.get(selectedFileAtom)).toEqual({ path: "src/app.ts" });
    expect(store.get(editorTabsByAppAtom).get(1)).toEqual([
      { path: "src/app.ts", pinned: true },
    ]);
    expect(store.get(editorTabsByAppAtom).has(2)).toBe(false);
  });

  it("disables reopening when all closed files have been deleted", () => {
    const store = createStore();
    store.set(
      recentlyClosedEditorTabsByAppAtom,
      new Map([[1, ["deleted.ts"]]]),
    );
    render(
      <Provider store={store}>
        <EditorCommandPalette appId={1} files={[]} />
      </Provider>,
    );
    expect(
      (screen.getByRole("button", { name: "Reopen" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
