// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrivateVendorDto } from "@/lib/api/types/vendor";
import { BrandImages } from "./BrandImages";

const remove = vi.fn(async () => undefined);

vi.mock("../VendorContext", () => ({
  useVendor: () => ({ active: { id: "vendor-1", role: "OWNER" } }),
}));
vi.mock("../hooks", () => ({
  useRemoveVendorImage: () => ({ mutateAsync: remove, isPending: false }),
  vendorKeys: { mine: (id: string) => ["vendor", id] },
}));
vi.mock("@/lib/api/upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/upload")>()),
  uploadFile: vi.fn(() => new Promise(() => {})),
}));

const vendor = (logoUrl: string | null, coverUrl: string | null) =>
  ({
    name: "Mama's Kitchen",
    logoUrl,
    coverUrl,
    location: { area: "Osu", town: "Accra" },
  }) as unknown as PrivateVendorDto;

const renderBrand = (v: PrivateVendorDto, readOnly = false) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BrandImages vendor={v} readOnly={readOnly} />
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("BrandImages", () => {
  it("Edit logo opens Replace, Remove and Cancel; Cancel closes them", () => {
    renderBrand(vendor("https://img.test/logo.webp", "https://img.test/cover.webp"));
    expect(screen.queryByRole("button", { name: /Replace/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Edit logo/ }));
    expect(screen.getByRole("group", { name: "Change your logo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Replace/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Remove/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Change your logo" })).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  });

  it("Edit cover photo works the same way, and Replace opens the picker without removing", () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    renderBrand(vendor("https://img.test/logo.webp", "https://img.test/cover.webp"));

    fireEvent.click(screen.getByRole("button", { name: /Edit cover photo/ }));
    expect(screen.getByRole("group", { name: "Change your cover photo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Replace/ }));

    expect(click).toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it("asks before removing, then removes the chosen image", async () => {
    renderBrand(vendor("https://img.test/logo.webp", null));
    fireEvent.click(screen.getByRole("button", { name: /Edit logo/ }));
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));

    expect(await screen.findByText("Remove your logo?")).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" }).at(-1) as HTMLElement);
    expect(remove).toHaveBeenCalledWith("logo");
  });

  it("offers Add when there is no image, and nothing to staff", () => {
    renderBrand(vendor(null, null));
    expect(screen.getByRole("button", { name: /Add logo/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add cover photo/ })).toBeTruthy();
    cleanup();

    renderBrand(vendor("https://img.test/logo.webp", "https://img.test/cover.webp"), true);
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
  });
});
