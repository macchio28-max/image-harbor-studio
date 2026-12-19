import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoRating } from "./PhotoRating";
import type { CullItem } from "./culling";

const photo: CullItem = { id: "one", file: new File([], "one.jpg"), thumb: null, rating: 2, locked: false, flagged: false };
afterEach(cleanup);
describe("Large photo classification", () => {
  it("assigns the exact chosen rating and clears it when pressed again", () => {
    const onChange = vi.fn();
    const { rerender } = render(<PhotoRating photo={photo} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Assegna 3 stelle" }));
    expect(onChange).toHaveBeenLastCalledWith({ rating: 3 });
    rerender(<PhotoRating photo={{ ...photo, rating: 3 }} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Assegna 3 stelle" }));
    expect(onChange).toHaveBeenLastCalledWith({ rating: 0 });
  });
  it("toggles the current photo's lock and flag", () => {
    const onChange = vi.fn();
    render(<PhotoRating photo={photo} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Lucchetto foto" }));
    expect(onChange).toHaveBeenLastCalledWith({ locked: true });
    fireEvent.click(screen.getByRole("button", { name: "Flag foto" }));
    expect(onChange).toHaveBeenLastCalledWith({ flagged: true });
  });
  it("does not pass classification pointer gestures to photo zoom", () => {
    const onPointerDown = vi.fn();
    render(<div onPointerDown={onPointerDown}><PhotoRating photo={photo} onChange={vi.fn()} /></div>);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Assegna 3 stelle" }));
    expect(onPointerDown).not.toHaveBeenCalled();
  });
});