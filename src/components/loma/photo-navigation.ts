export type Point = { x: number; y: number };

/** Center axes that fit; never drag an enlarged edge inside the viewport. */
export function boundedPhotoOffset(off: Point, width: number, height: number, imageWidth: number, imageHeight: number, scale: number): Point {
  const bound = (value: number, viewport: number, image: number) => image <= viewport ? (viewport - image) / 2 : Math.min(0, Math.max(viewport - image, value));
  return { x: bound(off.x, width, imageWidth * scale), y: bound(off.y, height, imageHeight * scale) };
}

export function photoSwipe(dx: number, dy: number): number {
  return Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0;
}

export function photoStep(index: number, direction: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.max(0, index) + direction));
}