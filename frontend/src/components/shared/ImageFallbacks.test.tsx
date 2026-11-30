// @vitest-environment jsdom

import { createElement, type ImgHTMLAttributes } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({
  default: (props: ImgHTMLAttributes<HTMLImageElement>) =>
    createElement("img", { ...props, alt: props.alt ?? "" }),
}));

import { FoodImage } from "./FoodImage";
import { Avatar } from "../ui/Avatar";

describe("image fallbacks", () => {
  it("shows the meal placeholder after a photo fails to load", () => {
    render(<FoodImage src="https://images.example.test/meal.webp" alt="Meal" sizes="100vw" />);

    fireEvent.error(screen.getByRole("img", { name: "Meal" }));

    expect(screen.getByRole("img", { name: "Meal" }).tagName).toBe("DIV");
  });

  it("shows initials after an avatar photo fails to load", () => {
    render(<Avatar name="Ama Mensah" src="https://images.example.test/avatar.webp" />);

    fireEvent.error(screen.getByRole("img", { name: "Ama Mensah" }).querySelector("img")!);

    expect(screen.getByText("AM")).toBeTruthy();
  });
});
