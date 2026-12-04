import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, expect, it, vi } from "vitest";
import { SelectedComponentsDisplay } from "./SelectedComponentDisplay";
import {
  selectedComponentsPreviewAtom,
  previewIframeRefAtom,
} from "@/atoms/previewAtoms";

afterEach(cleanup);

it("displays DOM context without a fake source location and removes its overlay", () => {
  const store = createStore();
  const postMessage = vi.fn();
  store.set(previewIframeRefAtom, {
    contentWindow: { postMessage },
  } as unknown as HTMLIFrameElement);
  store.set(selectedComponentsPreviewAtom, [
    {
      kind: "dom",
      id: "dom:button",
      name: "<button>",
      selector: "button",
      tagName: "button",
      pagePath: "/settings",
      textContent: "Save",
    },
  ]);
  render(
    <Provider store={store}>
      <SelectedComponentsDisplay />
    </Provider>,
  );
  expect(screen.getByText("DOM · /settings · button")).toBeTruthy();
  expect(screen.queryByText(/undefined/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "لغو انتخاب جزء" }));
  expect(store.get(selectedComponentsPreviewAtom)).toEqual([]);
  expect(postMessage).toHaveBeenCalledWith(
    { type: "remove-chareh-component-overlay", componentId: "dom:button" },
    "*",
  );
});
