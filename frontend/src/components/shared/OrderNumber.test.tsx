// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HandoverCode } from "./HandoverCode";
import { OrderNumber } from "./OrderNumber";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("OrderNumber", () => {
  it("preserves leading zeroes and identifies the order accessibly without copy controls", () => {
    render(
      <OrderNumber orderNumber="06" orderNumberDate="2020-12-08" reference="CL-MV5VVX" size="lg" />,
    );

    expect(screen.getByLabelText("Order number zero six, 8 Dec")).toBeTruthy();
    expect(screen.getByText("06")).toBeTruthy();
    expect(screen.getByLabelText("Reference CL-MV5VVX")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows only the original reference for an unnumbered legacy order", () => {
    render(<OrderNumber orderNumber={null} reference="CL-OLD123" />);

    expect(screen.getByText("CL-OLD123")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("N/A")).toBeNull();
  });

  it("shows the collection code and an unpadded order number without a copy control", () => {
    render(
      <HandoverCode
        code="482915"
        orderNumber="06"
      />,
    );

    expect(screen.getByText("482915")).toBeTruthy();
    expect(screen.getByLabelText("Order number 6")).toBeTruthy();
    expect(screen.getByText("6")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
