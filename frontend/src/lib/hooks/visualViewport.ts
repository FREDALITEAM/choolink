/** Correction needed to align a fixed element's measured bottom with the visible viewport bottom. */
export function visualViewportBottomOffset(
  elementBottom: number,
  currentOffset: number,
  visualHeight: number,
  visualOffsetTop: number,
): number {
  if (![elementBottom, currentOffset, visualHeight, visualOffsetTop].every(Number.isFinite))
    return 0;
  if (visualHeight <= 0) return 0;
  return currentOffset + elementBottom - (visualOffsetTop + visualHeight);
}
