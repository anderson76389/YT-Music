type TrackData = { badges?: unknown; flexColumns?: unknown; overlay?: unknown };
type TrackController = {
  computeShouldAddPaddingToMenu(data: TrackData): boolean;
  getMenu(): unknown;
  computeHasThumbnailOverlay(data: TrackData, ready: boolean): boolean;
  onPrescanVisible?(): void;
};

// Newly paginated rows keep YouTube's native lazy overlay. Only the initial
// batch needs eager preparation to avoid building buttons on first scroll.
const lazy = new WeakSet<object>();
export function deferNewOverlay(data: unknown): void {
  if (data && typeof data === 'object') lazy.add(data);
}

const installed = new WeakSet<object>();

function paddingCase(data: TrackData): 'plain' | 'explicit' | undefined {
  if (!Array.isArray(data?.flexColumns)) return;
  const badges = data.badges;
  if (badges == null || (Array.isArray(badges) && !badges.length)) return 'plain';
  if (!Array.isArray(badges) || badges.length !== 1) return;
  const badge = badges[0] as { musicInlineBadgeRenderer?: { icon?: { iconType?: unknown } } } | undefined;
  return badge?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE' ? 'explicit' : undefined;
}

/** The native menu measures its width before checking for an RSS badge.
 * Verify each common non-RSS case independently. Leave mixed badges,
 * podcasts and unrecognized renderer shapes to the site. */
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
  const verified: Partial<Record<'plain' | 'explicit', boolean>> = {};
  const fast = function (this: TrackController, data: TrackData) {
    const kind = arguments.length === 1 ? paddingCase(data) : undefined;
    if (!kind) return Reflect.apply(original, this, arguments);
    if (verified[kind]) return false;
    const result = original.call(this, data);
    verified[kind] ??= result === false;
    return result;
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
      if (arguments.length === 2 && ready === false && data?.overlay && !lazy.has(data) && Array.isArray(data.flexColumns)) {
        return hasOverlay.call(this, data, true);
      }
      return Reflect.apply(hasOverlay, this, arguments);
    },
  });
}
