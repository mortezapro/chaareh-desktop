import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import ResourcesPage from "./resources";

const { navigate, location } = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: { searchStr: "" },
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: typeof location }) => unknown;
  }) => select({ location }),
}));
vi.mock("./library-home", () => ({
  default: ({ embedded, filter }: { embedded: boolean; filter: string }) => (
    <div
      data-testid="library-content"
      data-embedded={embedded}
      data-filter={filter}
    >
      Library content
    </div>
  ),
}));
vi.mock("./templates", () => ({ default: () => <div>Templates content</div> }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  location.searchStr = "";
});

describe("ResourcesPage", () => {
  it.each(["library", "templates"] as const)(
    "opens the %s tab and navigates to the other tab",
    (tab) => {
      render(<ResourcesPage tab={tab} />);
      const activeName = tab === "library" ? "Themes" : "Templates";
      const otherName = tab === "library" ? "Templates" : "Themes";
      expect(screen.getByRole("heading", { name: "Resources" })).toBeTruthy();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getAllByRole("tablist")).toHaveLength(1);
      expect(
        screen
          .getByRole("tab", { name: activeName })
          .getAttribute("aria-selected"),
      ).toBe("true");
      expect(
        screen.getByText(
          tab === "library" ? "Library content" : "Templates content",
        ),
      ).toBeTruthy();
      expect(
        screen.queryByText(
          tab === "library" ? "Templates content" : "Library content",
        ),
      ).toBeNull();
      fireEvent.click(screen.getByRole("tab", { name: otherName }));
      expect(navigate).toHaveBeenCalledWith(
        tab === "library"
          ? { to: "/templates" }
          : { to: "/library", search: { filter: "themes" } },
      );
    },
  );

  it.each(["", "?filter=all"])(
    "opens themes for legacy library URL %s",
    (search) => {
      location.searchStr = search;
      render(<ResourcesPage tab="library" />);
      expect(
        screen
          .getByRole("tab", { name: "Themes" })
          .getAttribute("aria-selected"),
      ).toBe("true");
      expect(screen.queryByRole("tab", { name: "Library" })).toBeNull();
    },
  );

  it.each(["themes", "prompts", "media"])(
    "opens and navigates the %s filter through the single tab bar",
    (filter) => {
      location.searchStr = `?filter=${filter}`;
      render(<ResourcesPage tab="library" />);
      const label = filter[0].toUpperCase() + filter.slice(1);
      expect(
        screen.getByRole("tab", { name: label }).getAttribute("aria-selected"),
      ).toBe("true");
      expect(
        screen.getByTestId("library-content").getAttribute("data-filter"),
      ).toBe(filter);
      expect(
        screen.getByTestId("library-content").getAttribute("data-embedded"),
      ).toBe("true");
      expect(screen.queryByRole("tab", { name: "Library" })).toBeNull();
      fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
      expect(navigate).toHaveBeenCalledWith({ to: "/templates" });
    },
  );
});
