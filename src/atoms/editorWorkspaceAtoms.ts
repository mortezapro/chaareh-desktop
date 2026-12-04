import { atom } from "jotai";

export type EditorTab = { path: string; pinned: boolean };
export type EditorPreferences = {
  wordWrap: boolean;
  minimap: boolean;
  fontSize: number;
  tabSize: number;
};

export const editorTabsByAppAtom = atom<
  ReadonlyMap<number, readonly EditorTab[]>
>(new Map());
export const recentlyClosedEditorTabsByAppAtom = atom<
  ReadonlyMap<number, readonly string[]>
>(new Map());
export const editorPreferencesAtom = atom<EditorPreferences>({
  wordWrap: false,
  minimap: true,
  fontSize: 13,
  tabSize: 2,
});

export const openEditorTabAtom = atom(
  null,
  (get, set, input: { appId: number; path: string; pinned?: boolean }) => {
    const current = get(editorTabsByAppAtom);
    const tabs = [...(current.get(input.appId) ?? [])];
    const existing = tabs.findIndex((tab) => tab.path === input.path);
    if (existing >= 0) {
      if (input.pinned && !tabs[existing].pinned)
        tabs[existing] = { ...tabs[existing], pinned: true };
    } else {
      tabs.push({ path: input.path, pinned: input.pinned ?? false });
    }
    const next = new Map(current);
    next.set(input.appId, tabs);
    set(editorTabsByAppAtom, next);
  },
);

export const closeEditorTabAtom = atom(
  null,
  (get, set, input: { appId: number; path: string }) => {
    const current = get(editorTabsByAppAtom);
    const tabs = current.get(input.appId) ?? [];
    if (!tabs.some((tab) => tab.path === input.path)) return;
    const next = new Map(current);
    next.set(
      input.appId,
      tabs.filter((tab) => tab.path !== input.path),
    );
    set(editorTabsByAppAtom, next);
    const recent = new Map(get(recentlyClosedEditorTabsByAppAtom));
    recent.set(
      input.appId,
      [
        input.path,
        ...(recent.get(input.appId) ?? []).filter(
          (path) => path !== input.path,
        ),
      ].slice(0, 20),
    );
    set(recentlyClosedEditorTabsByAppAtom, recent);
  },
);

export const closeOtherEditorTabsAtom = atom(
  null,
  (get, set, input: { appId: number; path: string }) => {
    const tabs = get(editorTabsByAppAtom).get(input.appId) ?? [];
    const closed = tabs
      .filter((tab) => tab.path !== input.path)
      .map((tab) => tab.path);
    const next = new Map(get(editorTabsByAppAtom));
    next.set(
      input.appId,
      tabs.filter((tab) => tab.path === input.path),
    );
    set(editorTabsByAppAtom, next);
    const recent = new Map(get(recentlyClosedEditorTabsByAppAtom));
    recent.set(
      input.appId,
      [...closed.reverse(), ...(recent.get(input.appId) ?? [])].slice(0, 20),
    );
    set(recentlyClosedEditorTabsByAppAtom, recent);
  },
);

export const closeAllEditorTabsAtom = atom(null, (get, set, appId: number) => {
  const tabs = get(editorTabsByAppAtom).get(appId) ?? [];
  const next = new Map(get(editorTabsByAppAtom));
  next.set(appId, []);
  set(editorTabsByAppAtom, next);
  const recent = new Map(get(recentlyClosedEditorTabsByAppAtom));
  recent.set(
    appId,
    [
      ...tabs.map((tab) => tab.path).reverse(),
      ...(recent.get(appId) ?? []),
    ].slice(0, 20),
  );
  set(recentlyClosedEditorTabsByAppAtom, recent);
});
