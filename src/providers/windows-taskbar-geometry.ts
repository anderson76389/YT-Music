type Rect = { x: number; y: number; width: number; height: number };

// A transparent or restored borderless window can fill the work area
// without carrying the native maximized flag. Allow for DIP rounding.
export function coversWorkArea(window: Rect, area: Rect): boolean {
  return window.x <= area.x + 1 && window.y <= area.y + 1 &&
    window.x + window.width >= area.x + area.width - 1 &&
    window.y + window.height >= area.y + area.height - 1;
}

/** Windows auto-hide work areas typically end at, or within a few DIP
 * of, the physical display edge. Don't touch a normal visible taskbar. */
export function taskbarRevealShape(window: Rect, display: Rect, workArea: Rect): Rect[] {
  const bottom = display.y + display.height;
  const reserved = bottom - (workArea.y + workArea.height);
  if (reserved > 4 || reserved < 0 || window.y + window.height < bottom - 2) return [];
  const height = Math.min(window.height, bottom - window.y - 3);
  if (height <= 0 || height >= window.height) return [];
  return [{ x: 0, y: 0, width: window.width, height }];
}
