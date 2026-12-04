import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectSettingsWorkspace } from "./ProjectSettingsWorkspace";

vi.mock("@/components/GitHubConnector", () => ({
  GitHubConnector: () => <div>GitHub settings</div>,
}));
vi.mock("@/components/GithubCollaboratorManager", () => ({
  GithubCollaboratorManager: () => <div>Collaborators</div>,
}));
vi.mock("@/components/preview_panel/ProjectDatabaseSettings", () => ({
  ProjectDatabaseSettings: () => <div>Database settings</div>,
}));
vi.mock("@/components/project-integrations/ProjectIntegrations", () => ({
  ProjectIntegrations: () => <div>Product integrations</div>,
}));
vi.mock("@/components/project-settings/ProjectDeployment", () => ({
  ProjectDeployment: () => <div>Cloud deployment</div>,
}));
vi.mock("@/components/project-settings/ProjectThemeSettings", () => ({
  ProjectThemeSettings: () => <div>Project theme settings</div>,
}));
vi.mock("@/ipc/types", () => ({
  ipc: { system: { showItemInFolder: vi.fn() } },
}));

const project = {
  id: 7,
  name: "فروشگاه من",
  path: "store",
  resolvedPath: "C:/projects/store",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-02-01T00:00:00Z",
  isFavorite: false,
  collectionId: null,
  githubOrg: null,
  githubRepo: null,
  neonProjectId: null,
};

function renderWorkspace(
  initialSection: "overview" | "integrations" | "delivery" = "overview",
) {
  render(
    <ProjectSettingsWorkspace
      project={project}
      initialSection={initialSection}
      screenshotLoadFailed={false}
      chatsLoading={false}
      isOpeningChat={false}
      isFavoriteLoading={false}
      onScreenshotError={vi.fn()}
      onOpenChat={vi.fn()}
      onToggleFavorite={vi.fn()}
      onRename={vi.fn()}
      onRenameFolder={vi.fn()}
      onChangeLocation={vi.fn()}
      onCopy={vi.fn()}
      onDelete={vi.fn()}
      onEditCollection={vi.fn()}
      onRemoveCollection={vi.fn()}
    />,
  );
}

describe("ProjectSettingsWorkspace", () => {
  it("shows a concise overview before configuration details", () => {
    renderWorkspace();
    expect(screen.getByRole("heading", { name: "فروشگاه من" })).toBeTruthy();
    expect(screen.getByText("آخرین پیش‌نمایش")).toBeTruthy();
    expect(screen.getByText("Project theme settings")).toBeTruthy();
    expect(screen.queryByText("Database settings")).toBeNull();
  });

  it("gives the design editor its own section outside project management", () => {
    renderWorkspace();
    const management = screen.getByRole("region", { name: "مدیریت پروژه" });
    const design = screen.getByRole("region", { name: "تنظیمات طراحی پروژه" });
    expect(within(management).queryByText("Project theme settings")).toBeNull();
    expect(within(design).getByText("Project theme settings")).toBeTruthy();
    expect(
      within(management).getByRole("button", {
        name: /افزودن به گروه پروژه‌ها/,
      }),
    ).toBeTruthy();
  });

  it("marks publishing as coming soon and prevents opening it", () => {
    renderWorkspace();
    const publishing = screen.getByRole("tab", {
      name: "انتشار و نگهداری (به زودی)",
    });
    expect(publishing.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(publishing);
    expect(screen.queryByText("Cloud deployment")).toBeNull();
    expect(
      screen
        .getByRole("tab", { name: "نمای کلی" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("falls back to overview when publishing is requested as the initial section", () => {
    renderWorkspace("delivery");
    expect(screen.queryByText("Cloud deployment")).toBeNull();
    expect(
      screen
        .getByRole("tab", { name: "نمای کلی" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });
});
