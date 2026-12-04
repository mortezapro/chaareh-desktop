import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider, useAtomValue } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editorTabsByAppAtom } from "@/atoms/editorWorkspaceAtoms";
import { selectedFileAtom } from "@/atoms/viewAtoms";
import { EditorTabs } from "./EditorTabs";

const dirty = vi.hoisted(() => ({ paths: new Set<string>() }));
vi.mock("@/hooks/useUnsavedFiles", () => ({
  useUnsavedFiles: () => dirty.paths,
}));
function Tabs() {
  const tabs = useAtomValue(editorTabsByAppAtom).get(1) ?? [];
  return <EditorTabs appId={1} tabs={tabs} />;
}
function setup() {
  const store = createStore();
  store.set(
    editorTabsByAppAtom,
    new Map([
      [
        1,
        [
          { path: "first.ts", pinned: false },
          { path: "second.ts", pinned: false },
        ],
      ],
    ]),
  );
  store.set(selectedFileAtom, { path: "first.ts" });
  render(
    <Provider store={store}>
      <Tabs />
    </Provider>,
  );
  return store;
}
describe("EditorTabs navigation", () => {
  beforeEach(() => {
    dirty.paths = new Set();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("navigates and wraps with the keyboard while moving focus", () => {
    const store = setup();
    fireEvent.keyDown(screen.getAllByRole("tab")[0], { key: "ArrowRight" });
    expect(store.get(selectedFileAtom)).toEqual({ path: "second.ts" });
    expect(document.activeElement).toBe(screen.getAllByRole("tab")[1]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(store.get(selectedFileAtom)).toEqual({ path: "first.ts" });
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(store.get(selectedFileAtom)).toEqual({ path: "second.ts" });
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(store.get(selectedFileAtom)).toEqual({ path: "first.ts" });
  });
  it("closes a tab with Delete and selects its neighbor", () => {
    const store = setup();
    fireEvent.keyDown(screen.getAllByRole("tab")[0], { key: "Delete" });
    expect(
      store
        .get(editorTabsByAppAtom)
        .get(1)
        ?.map((tab) => tab.path),
    ).toEqual(["second.ts"]);
    expect(store.get(selectedFileAtom)).toEqual({ path: "second.ts" });
  });
  it("keeps dirty tabs open when discarding changes is declined", () => {
    dirty.paths.add("first.ts");
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const store = setup();
    fireEvent.click(screen.getByRole("button", { name: "بستن first.ts" }));
    expect(confirm).toHaveBeenCalled();
    expect(store.get(editorTabsByAppAtom).get(1)).toHaveLength(2);
  });
});
