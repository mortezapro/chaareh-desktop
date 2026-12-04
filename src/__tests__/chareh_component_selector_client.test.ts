import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseComponentSelection } from "../preview_iframe/componentSelection";

const source = fs.readFileSync(
  path.resolve("worker/chareh-component-selector-client.js"),
  "utf8",
);
const windows: Window[] = [];

function setup(html = "<main><button>Save</button></main>") {
  const hw = new Window({ url: "https://preview.test/settings?token=secret" });
  windows.push(hw);
  hw.document.body.innerHTML = html;
  const messages: any[] = [];
  const parent = { postMessage: (message: unknown) => messages.push(message) };
  const listeners = new Map<string, Set<(e: any) => void>>();
  const win = {
    parent,
    location: hw.location,
    scrollX: 0,
    scrollY: 0,
    addEventListener(type: string, listener: (e: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (e: any) => void) {
      listeners.get(type)?.delete(listener);
    },
  };
  vm.runInNewContext(source, {
    window: win,
    document: hw.document,
    navigator: hw.navigator,
    Element: hw.Element,
    NodeFilter: hw.NodeFilter,
    CSS: hw.CSS,
    getComputedStyle: hw.getComputedStyle.bind(hw),
    requestAnimationFrame: () => 0,
    console,
  });
  hw.document.dispatchEvent(new hw.Event("DOMContentLoaded"));
  const message = (data: unknown, sender: unknown = parent) => {
    listeners
      .get("message")
      ?.forEach((listener) => listener({ source: sender, data }));
  };
  const click = (selector: string) => {
    const target = hw.document.querySelector(selector)!;
    const event = {
      target,
      composedPath: () => [target],
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    };
    listeners.get("click")?.forEach((listener) => listener(event));
    return event;
  };
  const keydown = (key: string) => {
    listeners
      .get("keydown")
      ?.forEach((listener) => listener({ key, preventDefault: vi.fn() }));
  };
  return { hw, messages, message, click, keydown };
}

afterEach(async () => {
  await Promise.all(windows.splice(0).map((hw) => hw.happyDOM.close()));
});

describe("component selector client", () => {
  it("exits picking with Escape and keeps the selected overlay", () => {
    const { message, click, messages, keydown, hw } = setup();
    message({ type: "activate-chareh-component-selector" });
    click("button");
    keydown("Escape");
    expect(messages.at(-1)).toEqual({
      type: "chareh-component-selector-deactivated",
    });
    const count = messages.length;
    click("main");
    expect(messages).toHaveLength(count);
    expect(hw.document.querySelectorAll(".__chareh_overlay__")).toHaveLength(1);
  });

  it("selects multiple DOM elements in free mode with distinct ids", () => {
    const { message, click, messages, hw } = setup("<div>First</div>");
    message({ type: "activate-chareh-component-selector" });
    click("body > div");
    // An application may append siblings after picker overlays were mounted.
    const second = hw.document.createElement("div");
    second.id = "second";
    second.textContent = "Second";
    hw.document.body.appendChild(second);
    click("#second");
    const components = messages
      .filter((m) => m.type === "chareh-component-selected")
      .map((m) => m.component);
    expect(components).toHaveLength(2);
    expect(components[0].id).not.toBe(components[1].id);
    expect(hw.document.querySelector(components[1].selector)).toBe(second);
  });
  it("announces readiness without source tags and replays it for a late host", () => {
    const { message, messages } = setup();
    expect(messages).toContainEqual({
      type: "chareh-component-selector-initialized",
    });
    messages.length = 0;
    message({ type: "chareh-component-selector-status" });
    expect(messages).toEqual([
      { type: "chareh-component-selector-initialized" },
    ]);
  });

  it("selects an untagged element without mousemove or a subscription", () => {
    const { message, click, messages, hw } = setup();
    message({ type: "activate-chareh-component-selector" });
    const event = click("button");
    const selected = messages.find(
      (m) => m.type === "chareh-component-selected",
    );
    expect(parseComponentSelection(selected)).toMatchObject({
      kind: "dom",
      name: "<button>",
      textContent: "Save",
      pagePath: "/settings",
    });
    expect(hw.document.querySelector(selected.component.selector)).toBe(
      hw.document.querySelector("button"),
    );
    expect(JSON.stringify(selected)).not.toContain("secret");
    expect(selected.component).not.toHaveProperty("relativePath");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
    click("button");
    expect(messages.at(-1)).toEqual({
      type: "chareh-component-deselected",
      componentId: selected.component.id,
    });
  });

  it("preserves source-aware selections and supports tags added after readiness", () => {
    const { message, click, messages, hw } = setup();
    hw.document
      .querySelector("main")!
      .setAttribute("data-chareh-id", "src/Page.tsx:12:3");
    message({ type: "activate-chareh-component-selector" });
    click("button");
    expect(parseComponentSelection(messages.at(-1))).toMatchObject({
      relativePath: "src/Page.tsx",
      lineNumber: 12,
      name: "<main>",
    });
  });

  it("omits form values, hidden text, scripts and editable content", () => {
    const { message, click, messages } = setup(
      '<main>Public<input type="password" value="password-secret"><textarea>textarea-secret</textarea><div hidden>hidden-secret</div><div style="display:none">css-secret</div><script>script-secret</script><div contenteditable="true">editable-secret</div></main>',
    );
    message({ type: "activate-chareh-component-selector" });
    click("main");
    expect(messages.at(-1).component.textContent).toBe("Public");
  });

  it("bounds captured text and ignores foreign or malformed control messages", () => {
    const { message, click, messages } = setup(
      `<main>${"x".repeat(2000)}</main>`,
    );
    message(null);
    message({ type: "activate-chareh-component-selector" }, {});
    click("main");
    expect(messages.some((m) => m.type === "chareh-component-selected")).toBe(
      false,
    );
    message({ type: "activate-chareh-component-selector" });
    click("main");
    expect(messages.at(-1).component.textContent).toHaveLength(1000);
  });

  it("restores DOM overlays on the same route and removes them by selection id", () => {
    const { message, click, messages, hw } = setup();
    message({ type: "activate-chareh-component-selector" });
    click("button");
    const component = messages.at(-1).component;
    message({ type: "clear-chareh-component-overlays" });
    message({
      type: "restore-chareh-component-overlays",
      componentIds: [],
      domSelections: [component, { ...component, selector: "[" }],
    });
    expect(hw.document.querySelectorAll(".__chareh_overlay__")).toHaveLength(1);
    message({
      type: "remove-chareh-component-overlay",
      componentId: component.id,
    });
    expect(hw.document.querySelectorAll(".__chareh_overlay__")).toHaveLength(0);
    message({
      type: "restore-chareh-component-overlays",
      componentIds: [],
      domSelections: [{ ...component, pagePath: "/other" }],
    });
    expect(hw.document.querySelectorAll(".__chareh_overlay__")).toHaveLength(0);
  });
});
