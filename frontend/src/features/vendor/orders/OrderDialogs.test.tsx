// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import type { VendorOrderDto } from "@/lib/api/types/vendor";
import { CompleteDialog } from "./OrderDialogs";

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  get: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
}));

vi.mock("../hooks", () => ({
  useOrderAction: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
  useDispatch: vi.fn(),
  vendorKeys: { order: (vendorId: string, id: string) => ["vendor", vendorId, id] },
}));
vi.mock("@/lib/api/client", () => ({
  api: { get: mocks.get },
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: mocks.success, info: mocks.info, error: vi.fn() },
}));
vi.mock("@/lib/hooks/useOnline", () => ({ useOnline: () => true }));

const order = {
  id: "order-1",
  code: "CL-ABC123",
  orderNumber: "06",
  orderNumberDate: "2020-12-08",
  status: "READY",
  fulfilment: "PICKUP",
  handoverLocked: false,
  recipientName: "Ama Mensah",
  items: [{ mealId: "meal-1", mealName: "Jollof rice", quantity: 2 }],
} as unknown as VendorOrderDto;

function renderDialog() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <CompleteDialog order={order} vendorId="vendor-1" open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue(order);
  mocks.get.mockReset();
  mocks.success.mockReset();
  mocks.info.mockReset();
});

afterEach(cleanup);

describe("pickup collection confirmation", () => {
  it("shows the number and order details, then sends both codes only after confirmation", async () => {
    renderDialog();

    expect(screen.getByText("06")).toBeTruthy();
    expect(screen.getByText("Ama Mensah")).toBeTruthy();
    expect(screen.getByText("2 × Jollof rice")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Collection code"), { target: { value: "64" } });
    fireEvent.click(screen.getByRole("button", { name: "Check and hand over" }));
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText(/Hand over order 06 to Ama Mensah/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Yes, hand over" }));
    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        type: "complete",
        code: "64",
        orderNumber: "06",
      }),
    );
    expect(mocks.success).toHaveBeenCalledWith("Collected. Order 06 is complete.");
  });

  it("uses the server's wrong-code message and clears the entered code for a retry", async () => {
    mocks.mutateAsync.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: "CHL_E0001",
        key: "handover_code_invalid",
        message: "That code is not right. 2 attempts left.",
      }),
    );
    renderDialog();

    fireEvent.change(screen.getByLabelText("Collection code"), { target: { value: "64" } });
    fireEvent.click(screen.getByRole("button", { name: "Check and hand over" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, hand over" }));

    expect(await screen.findByText("That code is not right. 2 attempts left.")).toBeTruthy();
    expect((screen.getByLabelText("Collection code") as HTMLInputElement).value).toBe("");
  });
});
