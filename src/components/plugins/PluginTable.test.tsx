import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PluginTable, type PluginTableRow } from "./PluginTable";
import "@/i18n";

const rows: PluginTableRow[] = [
  { id: "1", name: "Alpha", kind: "Local", enabled: false },
  { id: "2", name: "Beta", kind: "HTTP", enabled: true },
  { id: "3", name: "Gamma", kind: "HTTP", enabled: false, enableBlocked: true },
].map((row) => ({
  ...row,
  status: row.enabled ? "Enabled" : "Disabled",
  tools: "3 tools",
  actions: <button>Details</button>,
  onOpen: vi.fn(),
}));
function setup(onCommand = vi.fn().mockResolvedValue(undefined)) {
  render(
    <PluginTable
      rows={rows}
      label="Installed plugins"
      onCommand={onCommand}
      allowDelete
    />,
  );
  return onCommand;
}
function selectAll() {
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Select all visible plugins" }),
  );
}

describe("PluginTable", () => {
  it("keeps the table columns while loading and replaces skeletons with plugin rows", () => {
    const props = { rows, label: "Installed plugins", onCommand: vi.fn() };
    const { rerender } = render(<PluginTable {...props} loading />);
    expect(
      screen
        .getByRole("table")
        .closest("[aria-busy]")
        ?.getAttribute("aria-busy"),
    ).toBe("true");
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    const placeholders = screen.getAllByTestId("plugin-skeleton-row");
    expect(placeholders).toHaveLength(5);
    for (const row of placeholders)
      expect(row.querySelectorAll("td")).toHaveLength(6);
    expect(screen.queryByTestId("plugin-row")).toBeNull();
    expect(screen.getByRole("textbox").hasAttribute("disabled")).toBe(true);
    rerender(<PluginTable {...props} loading={false} />);
    expect(screen.queryByTestId("plugin-skeleton-row")).toBeNull();
    expect(screen.getAllByTestId("plugin-row")).toHaveLength(3);
  });
  it("renders a semantic table and enables only eligible selected plugins", async () => {
    const command = setup();
    expect(
      screen.getByRole("table", { name: "Installed plugins" }),
    ).toBeTruthy();
    selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Enable selected" }));
    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1" }),
      "enable",
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("checkbox", { name: "Select Alpha" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
  });
  it("disables only selected enabled plugins", async () => {
    const command = setup();
    selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Disable selected" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith(
        expect.objectContaining({ id: "2" }),
        "disable",
      ),
    );
    expect(command).toHaveBeenCalledTimes(1);
  });
  it("clears selection when filtering so hidden rows cannot be changed", async () => {
    const command = setup();
    selectAll();
    fireEvent.change(screen.getByRole("textbox", { name: "Search plugins…" }), {
      target: { value: "Alpha" },
    });
    expect(
      screen.queryByRole("button", { name: "Enable selected" }),
    ).toBeNull();
    selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Enable selected" }));
    await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({ id: "1" }),
      "enable",
    );
  });
  it("keeps failed rows selected and reports partial success", async () => {
    const command = setup(
      vi.fn().mockImplementation(async (row: PluginTableRow) => {
        if (row.id === "2") throw new Error("offline");
      }),
    );
    selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    const dialog = screen.getByRole("alertdialog");
    expect(command).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(screen.getByText(/2 completed · 1 failed/)).toBeTruthy(),
    );
    expect(
      screen
        .getByRole("checkbox", { name: "Select Beta" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen
        .getByRole("checkbox", { name: "Select Alpha" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });
  it("cancels bulk deletion without issuing commands", () => {
    const command = setup();
    selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(command).not.toHaveBeenCalled();
  });
  it("does not select unavailable status rows", () => {
    const command = vi.fn();
    render(
      <PluginTable
        rows={[{ ...rows[0], disabled: true }]}
        label="Unavailable plugins"
        onCommand={command}
      />,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: "Select all visible plugins",
    });
    expect(
      checkbox.hasAttribute("disabled") ||
        checkbox.getAttribute("aria-disabled") === "true",
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Enable selected" }),
    ).toBeNull();
  });
  it("filters enabled rows and shows a mixed select-all state", () => {
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    expect(
      screen
        .getByRole("checkbox", { name: "Select all visible plugins" })
        .getAttribute("aria-checked"),
    ).toBe("mixed");
    fireEvent.click(screen.getByRole("button", { name: "Enabled" }));
    expect(screen.queryByRole("button", { name: "Open Alpha" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Beta" })).toBeTruthy();
  });
});
