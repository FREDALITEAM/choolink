// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImageDto } from "@/lib/api/types/marketplace";
import { ImageUploader } from "./ImageUploader";

vi.mock("@/lib/api/upload", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/upload")>();
  return {
    ...actual,
    uploadFile: vi.fn(() => new Promise(() => {})),
  };
});

const image = (id: string): ImageDto => ({
  id,
  url: null,
  cardUrl: null,
  sortOrder: 0,
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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

  it("revokes preview URLs for rejected and oversized files", async () => {
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-preview");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    renderUploader([]);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, {
      target: { files: [new File(["bad"], "notes.txt", { type: "text/plain" })] },
    });
    expect(await screen.findByText("Choose an image file.")).toBeTruthy();
    expect(revoke).toHaveBeenCalledWith("blob:test-preview");
    expect(screen.queryByRole("img")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Dismiss error/ }));
    fireEvent.change(input, {
      target: {
        files: [
          new File([new Uint8Array(6 * 1024 * 1024)], "large.png", { type: "image/png" }),
        ],
      },
    });
    expect(await screen.findByText(/limit is 5 MB/)).toBeTruthy();
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("revokes an active upload preview when the uploader unmounts", () => {
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:active-preview");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const { unmount } = renderUploader([]);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["image"], "meal.png", { type: "image/png" })] },
    });
    expect(create).toHaveBeenCalledWith(expect.any(File));

    unmount();

    expect(revoke).toHaveBeenCalledWith("blob:active-preview");
  });

  it("revokes an earlier pending preview when a photo is replaced", () => {
    const create = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValueOnce("blob:first-preview")
      .mockReturnValueOnce("blob:replacement-preview");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    render(
      <ImageUploader
        images={[image("existing")]}
        uploadPath="vendor/logo"
        compact
        editActions
        max={1}
        onUploaded={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    const firstInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(firstInput, {
      target: { files: [new File(["first"], "first.png", { type: "image/png" })] },
    });

    fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    const replacementInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(replacementInput, {
      target: { files: [new File(["replacement"], "replacement.png", { type: "image/png" })] },
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith("blob:first-preview");
  });
});
