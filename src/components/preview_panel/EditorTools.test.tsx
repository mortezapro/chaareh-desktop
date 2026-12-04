import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { editorPreferencesAtom } from "@/atoms/editorWorkspaceAtoms";
import { EditorTools } from "./EditorTools";

describe("EditorTools", () => {
  it("dispatches Monaco navigation and folding actions", () => {
    const onAction = vi.fn();
    render(
      <Provider store={createStore()}>
        <EditorTools onAction={onAction} />
      </Provider>,
    );
    for (const [name, action] of [
      ["Find in file", "actions.find"],
      ["Replace in file", "editor.action.startFindReplaceAction"],
      ["Go to line", "editor.action.gotoLine"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(onAction).toHaveBeenLastCalledWith(action);
    }
    for (const [label, action] of [
      ["Duplicate line / selection", "editor.action.copyLinesDownAction"],
      ["Toggle line comment", "editor.action.commentLine"],
      ["Select all occurrences", "editor.action.selectHighlights"],
      ["Fold all", "editor.foldAll"],
      ["Unfold all", "editor.unfoldAll"],
    ]) {
      fireEvent.click(
        screen.getByRole("button", { name: "More editor tools" }),
      );
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(onAction).toHaveBeenLastCalledWith(action);
    }
  });

  it("keeps advanced tools hidden until requested and resets the view", () => {
    const store = createStore();
    store.set(editorPreferencesAtom, {
      fontSize: 20,
      tabSize: 4,
      wordWrap: true,
      minimap: false,
    });
    render(
      <Provider store={store}>
        <EditorTools onAction={vi.fn()} />
      </Provider>,
    );
    expect(screen.queryByRole("button", { name: "Fold all" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Increase font size" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More editor tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset editor view" }));
    expect(store.get(editorPreferencesAtom)).toEqual({
      fontSize: 13,
      tabSize: 2,
      wordWrap: false,
      minimap: true,
    });
  });

  it("updates shared preferences while keeping font size within bounds", () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <EditorTools onAction={vi.fn()} />
      </Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Word wrap" }));
    fireEvent.click(screen.getByRole("button", { name: "More editor tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Minimap" }));
    expect(store.get(editorPreferencesAtom)).toMatchObject({
      wordWrap: true,
      minimap: false,
    });
    expect(
      screen
        .getByRole("button", { name: "Word wrap" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    for (let index = 0; index < 30; index++)
      fireEvent.click(
        screen.getByRole("button", { name: "Increase font size" }),
      );
    expect(store.get(editorPreferencesAtom).fontSize).toBe(24);
    for (let index = 0; index < 30; index++)
      fireEvent.click(
        screen.getByRole("button", { name: "Decrease font size" }),
      );
    expect(store.get(editorPreferencesAtom).fontSize).toBe(10);
  });
});
