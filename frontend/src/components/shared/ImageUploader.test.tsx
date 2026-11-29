// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImageDto } from "@/lib/api/types/marketplace";
import { ImageUploader } from "./ImageUploader";

const image = (id: string): ImageDto => ({
  id,
  url: null,
  cardUrl: null,
  sortOrder: 0,
});

afterEach(cleanup);

const renderUploader = (images: ImageDto[]) =>
  render(
    <ImageUploader
      images={images}
      uploadPath="vendor/meals/meal-id/images"
      max={3}
      onUploaded={vi.fn()}
      onRemove={vi.fn()}
    />,
  );

describe("ImageUploader photo limit", () => {
  it("hides upload controls and shows the limit when full", () => {
    renderUploader([image("one"), image("two"), image("three")]);

    expect(screen.getByText("Up to 3 photos")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose photos" })).toBeNull();
    expect(screen.queryByText(/Drag photos here/)).toBeNull();
    expect(screen.getByRole("button", { name: "Remove photo 1" })).toBeTruthy();
  });

  it("keeps upload controls available below the limit", () => {
    renderUploader([image("one"), image("two")]);

    expect(screen.getByRole("button", { name: "Choose photos" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take a photo" })).toBeNull();
    expect(screen.queryByText("Up to 3 photos")).toBeNull();
  });

  it("shows a named Edit action and Replace does not remove the current photo", () => {
    const onRemove = vi.fn();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render(
      <ImageUploader
        images={[image("logo")]}
        uploadPath="vendor/logo"
        compact
        editActions
        editLabel="logo"
        max={1}
        onUploaded={vi.fn()}
        onRemove={onRemove}
      />,
    );

    expect(screen.getByRole("button", { name: "Edit logo" })).toBeTruthy();
    expect(screen.queryByText("Up to 1 photo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Edit logo" }));

    expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(clickSpy).toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
    clickSpy.mockRestore();
  });
});
