import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { SidebarToolsMenu } from "./SidebarToolsMenu";

afterEach(cleanup);

describe("SidebarToolsMenu", () => {
  it.each([
    ["Resources", "/library"],
    ["Plugins", "/plugins"],
  ] as const)(
    "keeps %s inside Tools and navigates when selected",
    async (label, route) => {
      const onNavigate = vi.fn();
      render(
        <SidebarToolsMenu pathname="/" isRtl={false} onNavigate={onNavigate} />,
      );
      expect(screen.queryByRole("menuitem")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Tools" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: label }));
      expect(screen.queryByRole("menuitem", { name: "Templates" })).toBeNull();
      expect(screen.queryByRole("menuitem", { name: "Library" })).toBeNull();
      expect(onNavigate).toHaveBeenCalledWith(route);
      await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
    },
  );

  it.each(["/library/details", "/templates"])(
    "marks Resources active for %s in the RTL menu",
    async (pathname) => {
      render(
        <SidebarToolsMenu pathname={pathname} isRtl onNavigate={vi.fn()} />,
      );
      const trigger = screen.getByRole("button", { name: "Tools" });
      expect(trigger.className).toContain("desktop-rail-active");
      fireEvent.click(trigger);
      expect(
        (
          await screen.findByRole("menuitem", { name: "Resources" })
        ).getAttribute("aria-current"),
      ).toBe("page");
      expect(screen.getByRole("menu").getAttribute("dir")).toBe("rtl");
    },
  );
});
