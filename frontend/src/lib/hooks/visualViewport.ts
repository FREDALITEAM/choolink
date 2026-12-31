/** Distance from the layout viewport's bottom edge to the visible visual viewport's bottom edge. */
export function visualViewportBottomOffset(
  layoutHeight: number,
  visualHeight: number,
  visualOffsetTop: number,
): number {
  if (![layoutHeight, visualHeight, visualOffsetTop].every(Number.isFinite)) return 0;
  if (layoutHeight <= 0 || visualHeight <= 0) return 0;
  return Math.max(0, layoutHeight - visualHeight - visualOffsetTop);
}
