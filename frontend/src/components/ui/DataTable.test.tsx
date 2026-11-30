// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "./DataTable";

afterEach(cleanup);

type Row = { id: string; name: string };

function renderTable(onRowClick: (row: Row) => void) {
  return render(
    <DataTable
      caption="Example rows"
      columns={[
        {
          key: "name",
          header: "Name",
          cell: (row: Row) => (
            <div>
              <span>{row.name}</span>
              <button type="button">Nested action</button>
            </div>
          ),
        },
      ]}
      rows={[{ id: "one", name: "First row" }]}
      getRowId={(row) => row.id}
      onRowClick={onRowClick}
    />,
  );
}

describe("DataTable row activation", () => {
  it("ignores key and click events from nested controls", () => {
    const onRowClick = vi.fn();
    renderTable(onRowClick);

    const nestedButtons = screen.getAllByRole("button", { name: "Nested action" });
    fireEvent.keyDown(nestedButtons[0], { key: "Enter" });
    fireEvent.keyDown(nestedButtons[0], { key: " " });
    fireEvent.click(nestedButtons[0]);

    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("activates the row itself by keyboard and allows non-control row clicks", () => {
    const onRowClick = vi.fn();
    renderTable(onRowClick);

    const rows = screen.getAllByText("First row");
    const desktopRow = rows[0].closest("tr");
    expect(desktopRow).not.toBeNull();
    fireEvent.keyDown(desktopRow!, { key: "Enter" });
    fireEvent.click(rows[0]);

    expect(onRowClick).toHaveBeenCalledTimes(2);
    expect(onRowClick).toHaveBeenLastCalledWith({ id: "one", name: "First row" });
  });
});
