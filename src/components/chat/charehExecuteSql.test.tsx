import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CharehExecuteSql } from "./CharehExecuteSql";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        changesDatabaseSchema: "Changes database schema",
        destructiveDataChange: "Destructive data change",
      })[key] ?? key,
  }),
}));

describe("CharehExecuteSql", () => {
  it("shows a schema mutation indicator for DDL", () => {
    render(
      <CharehExecuteSql>CREATE TABLE users (id bigint);</CharehExecuteSql>,
    );

    expect(screen.getByText("Changes database schema")).toBeTruthy();
  });

  it("extracts SQL text from string children mixed with React nodes", () => {
    render(
      <CharehExecuteSql>
        {"CREATE "}
        <span>ignored</span>
        {"TABLE users (id bigint);"}
      </CharehExecuteSql>,
    );

    expect(screen.getByText("Changes database schema")).toBeTruthy();
  });

  it("omits the schema mutation indicator for ordinary queries", () => {
    render(<CharehExecuteSql>SELECT * FROM users;</CharehExecuteSql>);

    expect(screen.queryByText("Changes database schema")).toBeNull();
  });

  it("shows a destructive data indicator for deletes", () => {
    render(
      <CharehExecuteSql>DELETE FROM users WHERE id = 1;</CharehExecuteSql>,
    );

    expect(screen.getByText("Destructive data change")).toBeTruthy();
  });
});
