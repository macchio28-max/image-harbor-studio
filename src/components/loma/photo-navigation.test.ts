import { describe, expect, it } from "vitest";
import { boundedPhotoOffset, photoStep, photoSwipe } from "./photo-navigation";

describe("single-photo navigation", () => {
  it("keeps a FIT photo centered despite dragging", () => {
    expect(boundedPhotoOffset({ x: 900, y: -700 }, 1000, 800, 1600, 1000, 0.5)).toEqual({ x: 100, y: 150 });
  });
  it("stops enlarged movement at all four edges", () => {
    expect(boundedPhotoOffset({ x: 900, y: 700 }, 1000, 800, 1600, 1000, 1)).toEqual({ x: 0, y: 0 });
    expect(boundedPhotoOffset({ x: -900, y: -700 }, 1000, 800, 1600, 1000, 1)).toEqual({ x: -600, y: -200 });
  });
  it("centers an axis that still fits while allowing the enlarged axis to move", () => {
    expect(boundedPhotoOffset({ x: -200, y: -200 }, 1000, 800, 600, 1200, 1)).toEqual({ x: 200, y: -200 });
  });
  it("swipes left to next and right to previous", () => {
    expect(photoSwipe(-120, 20)).toBe(1);
    expect(photoSwipe(120, 20)).toBe(-1);
  });
  it("ignores small or predominantly vertical gestures", () => {
    expect(photoSwipe(20, 0)).toBe(0);
    expect(photoSwipe(80, 100)).toBe(0);
  });
  it("moves right forward and left backward in the displayed order without wrapping", () => {
    expect(photoStep(1, 1, 3)).toBe(2);
    expect(photoStep(1, -1, 3)).toBe(0);
    expect(photoStep(2, 1, 3)).toBe(2);
    expect(photoStep(0, -1, 3)).toBe(0);
  });
});