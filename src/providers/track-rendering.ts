type TrackData = { badges?: unknown; flexColumns?: unknown; overlay?: unknown };
type TrackController = {
  computeShouldAddPaddingToMenu(data: TrackData): boolean;
  getMenu(): unknown;
  computeHasThumbnailOverlay(data: TrackData, ready: boolean): boolean;
  onPrescanVisible?(): void;
};

const installed = new WeakSet<object>();

/** YouTube measures menu width before checking whether a badge needs
 * padding. Avoid synchronous layout on every unbadged row in a continuation.
 * Keep the original calculation for badges and unknown renderer shapes. */
export function optimizeTrackRendering(row: Element): void {
  if (row.localName !== 'ytmusic-responsive-list-item-renderer') return;
  const controller = (row as Element & { polymerController?: TrackController }).polymerController;
  if (!controller || typeof controller.getMenu !== 'function') return;
  const proto = Object.getPrototypeOf(controller) as TrackController | null;
  if (!proto || installed.has(proto)) return;
  const key = 'computeShouldAddPaddingToMenu';
  const descriptor = Object.getOwnPropertyDescriptor(proto, key);
  if (!descriptor?.writable || typeof descriptor.value !== 'function' || descriptor.value.length !== 1) return;
  const original: TrackController[typeof key] = descriptor.value;
  let verified: boolean | undefined;
  const fast = function (this: TrackController, data: TrackData) {
    if (arguments.length === 1 && Array.isArray(data?.flexColumns) &&
        (data.badges == null || (Array.isArray(data.badges) && data.badges.length === 0))) {
      if (verified) return false;
      const result = original.call(this, data);
      verified ??= result === false;
      return result;
    }
    return Reflect.apply(original, this, arguments);
  };
  if (!Reflect.defineProperty(proto, key, { ...descriptor, value: fast })) return;
  installed.add(proto);

  // Build the native cover button with the row, before it crosses the
  // viewport. Never trigger onVisible, play media, or change view reporting.
  const overlayKey = 'computeHasThumbnailOverlay';
  const overlay = Object.getOwnPropertyDescriptor(proto, overlayKey);
  if (typeof controller.onPrescanVisible !== 'function' || !overlay?.writable ||
      typeof overlay.value !== 'function' || overlay.value.length !== 2) return;
  const hasOverlay: TrackController[typeof overlayKey] = overlay.value;
  Reflect.defineProperty(proto, overlayKey, {
    ...overlay,
    value(this: TrackController, data: TrackData, ready: boolean) {
      if (arguments.length === 2 && ready === false && data?.overlay && Array.isArray(data.flexColumns)) {
        return hasOverlay.call(this, data, true);
      }
      return Reflect.apply(hasOverlay, this, arguments);
    },
  });
}
