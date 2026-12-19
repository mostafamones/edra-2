/**
 * Geometry for the square avatar crop (mirrors `web/src/modules/account/crop.ts`).
 * The image covers a square viewport at zoom 1 and is displaced by `offset` from the viewport centre
 * in viewport pixels. The circular preview is the viewport's inscribed circle.
 */
export type Size = Readonly<{ width: number; height: number }>;
export type Point = Readonly<{ x: number; y: number }>;

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

function baseScale(image: Size, viewport: number): number {
  return viewport / Math.min(image.width, image.height);
}

/** Keeps the image covering the whole square viewport. */
export function clampOffset(offset: Point, image: Size, viewport: number, zoom: number): Point {
  const scale = baseScale(image, viewport) * zoom;
  const maxX = Math.max(0, (image.width * scale - viewport) / 2);
  const maxY = Math.max(0, (image.height * scale - viewport) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)),
    y: Math.min(maxY, Math.max(-maxY, offset.y)),
  };
}

/** Adjusts pan offset when zooming around the viewport centre. */
export function zoomOffset(offset: Point, image: Size, viewport: number, from: number, to: number): Point {
  const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, to));
  const ratio = clampedZoom / from;
  return clampOffset({ x: offset.x * ratio, y: offset.y * ratio }, image, viewport, clampedZoom);
}

/** Integer square crop rectangle in source image pixels, clamped inside image bounds. */
export function cropRect(image: Size, viewport: number, zoom: number, offset: Point): Readonly<{ originX: number; originY: number; width: number; height: number }> {
  const scale = baseScale(image, viewport) * zoom;
  const clamped = clampOffset(offset, image, viewport, zoom);
  const side = Math.min(image.width, image.height, viewport / scale);
  const rawX = image.width / 2 - clamped.x / scale - side / 2;
  const rawY = image.height / 2 - clamped.y / scale - side / 2;
  const roundedSide = Math.max(1, Math.min(image.width, image.height, Math.round(side)));
  const originX = Math.max(0, Math.min(image.width - roundedSide, Math.round(rawX)));
  const originY = Math.max(0, Math.min(image.height - roundedSide, Math.round(rawY)));
  return { originX, originY, width: roundedSide, height: roundedSide };
}

/** Display dimensions and top-left position inside the viewport. */
export function imageLayout(image: Size, viewport: number, zoom: number, offset: Point): Readonly<{ width: number; height: number; left: number; top: number }> {
  const scale = baseScale(image, viewport) * zoom;
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    width,
    height,
    left: (viewport - width) / 2 + offset.x,
    top: (viewport - height) / 2 + offset.y,
  };
}
