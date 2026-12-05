const MARKER = 'data-ytmd-guide-fit';
const HEIGHT = '--ytmd-guide-fit-height';

/** Match the playlist viewport to the top of the actual playback bar.
 * The top of the sidebar and the native player's position never change. */
export function guideViewportHeight(top: number, bottom: number): number | undefined {
  const height = Math.floor(bottom - Math.max(0, top));
  return Number.isFinite(height) && height >= 80 ? height : undefined;
}

export type GuideViewportState = {
  fitted: Set<HTMLElement>;
  observed: Set<Element>;
};

export function clearGuideViewport(state: GuideViewportState): void {
  for (const element of state.fitted) {
    element.removeAttribute(MARKER);
    element.style.removeProperty(HEIGHT);
  }
  state.fitted.clear();
  state.observed.clear();
}

function findGuideScroller(guide: HTMLElement, view: Window): HTMLElement | null {
  // Start at the native playlist section, then follow its actual scrolling
  // ancestors. Do not select an arbitrary nested horizontal carousel.
  const entries = guide.querySelectorAll('ytmusic-guide-entry-renderer, ytmusic-guide-playlist-renderer');
  let candidate = entries.item(entries.length - 1)?.parentElement ?? null;
  while (candidate && candidate !== guide) {
    const overflow = view.getComputedStyle(candidate).overflowY;
    if (/^(auto|scroll|overlay)$/.test(overflow) &&
        candidate.getBoundingClientRect().height > 0) return candidate;
    candidate = candidate.parentElement;
  }
  const wrapper = guide.querySelector<HTMLElement>('#guide-wrapper');
  if (wrapper && /^(auto|scroll|overlay)$/.test(view.getComputedStyle(wrapper).overflowY)) return wrapper;
  return null;
}

export function syncGuideViewport(doc: Document, state: GuideViewportState): void {
  const view = doc.defaultView;
  const guide = doc.querySelector<HTMLElement>('ytmusic-guide-renderer#guide, ytmusic-guide-renderer');
  const layout = doc.querySelector<HTMLElement>('ytmusic-app-layout#layout');
  const player = doc.querySelector<HTMLElement>('ytmusic-player-bar');
  if (!view || !guide || !layout) {
    clearGuideViewport(state);
    return;
  }
  const guideRect = guide.getBoundingClientRect();
  const nextObserved = new Set<Element>([guide, layout]);
  if (player) nextObserved.add(player);
  const expanded = layout.getAttribute('player-ui-state') === 'FULLSCREEN' ||
    player?.hasAttribute('player-fullscreened') ||
    layout.hasAttribute('data-ytmd-expanded-video') ||
    !!doc.fullscreenElement;
  const next = new Map<HTMLElement, number>();
  if (!expanded && guideRect.width > 96 && guideRect.height > 0 &&
      view.getComputedStyle(guide).visibility !== 'hidden') {
    const rect = player?.getBoundingClientRect();
    const visible = player && rect && rect.height > 0 && rect.top > guideRect.top &&
      rect.top < view.innerHeight && view.getComputedStyle(player).display !== 'none' &&
      view.getComputedStyle(player).visibility !== 'hidden' && layout.hasAttribute('player-visible');
    const bottom = visible ? rect.top : view.innerHeight;
    const scroller = findGuideScroller(guide, view);
    const wrapper = guide.querySelector<HTMLElement>('#guide-wrapper');
    // Fit outer guide and its native viewport only. The wrapper may apply a
    // second height reservation even when the guide itself is correctly sized.
    for (const element of new Set([guide, wrapper, scroller])) {
      if (!element) continue;
      const bounds = element.getBoundingClientRect();
      if (bounds.height <= 0 || bounds.width <= 0) continue;
      const height = guideViewportHeight(bounds.top, bottom);
      if (height === undefined) continue;
      next.set(element, height);
      nextObserved.add(element);
    }
  }
  for (const element of state.fitted) {
    if (!next.has(element)) {
      element.removeAttribute(MARKER);
      element.style.removeProperty(HEIGHT);
    }
  }
  for (const [element, height] of next) {
    const value = height + 'px';
    if (element.style.getPropertyValue(HEIGHT) !== value) element.style.setProperty(HEIGHT, value);
    if (!element.hasAttribute(MARKER)) element.setAttribute(MARKER, '');
  }
  state.fitted = new Set(next.keys());
  state.observed = nextObserved;
}
