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

const SCROLL = /^(auto|scroll|overlay)$/;
const CLIP = /^(auto|scroll|overlay|hidden|clip)$/;
const GUIDE_CONTAINER = '#guide, #guide-wrapper, #guide-content, #guide-container, #guide-scroll-container, #guide-scrollable';

function visibleBox(element: HTMLElement, view: Window): boolean {
  const rect = element.getBoundingClientRect();
  const style = view.getComputedStyle(element);
  return !element.hidden && rect.width > 0 && rect.height > 0 &&
    style.display !== 'none' && style.visibility !== 'hidden';
}

/** Computed longhands are normally populated by Chromium. Account for
 * DOM implementations or inline shorthand declarations without one. */
function verticalOverflow(element: HTMLElement, view: Window): string {
  const style = view.getComputedStyle(element);
  const values = style.overflow.trim().split(/\s+/);
  return style.overflowY || values[1] || values[0] || 'visible';
}

function findGuideScroller(guide: HTMLElement, view: Window): HTMLElement | null {
  // Start at the native playlist section, then follow its actual scrolling
  // ancestors. Do not select an arbitrary nested horizontal carousel.
  const entries = Array.from(guide.querySelectorAll<HTMLElement>(
    'ytmusic-guide-entry-renderer, ytmusic-guide-playlist-renderer, ytmusic-guide-playlist-section-renderer',
  ));
  const last = [...entries].reverse().find((entry) => visibleBox(entry, view)) ?? entries.at(-1);
  let candidate = last?.parentElement ?? null;
  while (candidate && candidate !== guide) {
    if (SCROLL.test(verticalOverflow(candidate, view)) && visibleBox(candidate, view)) return candidate;
    candidate = candidate.parentElement;
  }
  return Array.from(guide.querySelectorAll<HTMLElement>(GUIDE_CONTAINER))
    .find((element) => SCROLL.test(verticalOverflow(element, view)) && visibleBox(element, view)) ??
    (SCROLL.test(verticalOverflow(guide, view)) ? guide : null);
}

/** Include the clipping chain, not just the inner list. In some guide
 * variants #guide-wrapper is an ancestor of ytmusic-guide-renderer;
 * in others it lives inside it. A single short ancestor clips every row. */
function guideContainers(guide: HTMLElement, view: Window): Set<HTMLElement> {
  const containers = new Set<HTMLElement>([guide]);
  const scroller = findGuideScroller(guide, view);
  if (scroller) {
    let element: HTMLElement | null = scroller;
    while (element && element !== guide) {
      if (element === scroller || element.matches(GUIDE_CONTAINER) ||
          CLIP.test(verticalOverflow(element, view))) containers.add(element);
      element = element.parentElement;
    }
  } else {
    for (const element of guide.querySelectorAll<HTMLElement>(GUIDE_CONTAINER)) {
      if (CLIP.test(verticalOverflow(element, view))) containers.add(element);
    }
  }
  let parent = guide.parentElement;
  while (parent && !parent.matches('ytmusic-app, ytmusic-app-layout, body, html')) {
    if (parent.matches(GUIDE_CONTAINER)) containers.add(parent);
    parent = parent.parentElement;
  }
  return containers;
}

export function syncGuideViewport(doc: Document, state: GuideViewportState): void {
  const view = doc.defaultView;
  const layout = doc.querySelector<HTMLElement>('ytmusic-app-layout#layout');
  if (!view || !layout) {
    clearGuideViewport(state);
    return;
  }
  const guides = Array.from(doc.querySelectorAll<HTMLElement>('ytmusic-guide-renderer'));
  const bars = Array.from(doc.querySelectorAll<HTMLElement>('ytmusic-player-bar'));
  const nextObserved = new Set<Element>([layout, ...guides, ...bars]);
  const guide = guides.find((element) => visibleBox(element, view) &&
    element.getBoundingClientRect().width > 96);
  const player = bars.find((bar) => visibleBox(bar, view) &&
    view.getComputedStyle(bar).opacity !== '0' && bar.getAttribute('aria-hidden') !== 'true');
  const expanded = layout.getAttribute('player-ui-state') === 'FULLSCREEN' ||
    bars.some((bar) => bar.hasAttribute('player-fullscreened')) ||
    layout.hasAttribute('data-ytmd-expanded-video') ||
    !!doc.fullscreenElement;
  const next = new Map<HTMLElement, number>();
  if (guide && !expanded) {
    const guideRect = guide.getBoundingClientRect();
    const rect = player?.getBoundingClientRect();
    // Use rendered geometry even when the native player-visible marker is
    // missing during a page transition. Hidden/offscreen bars don't reserve space.
    const bottom = rect && rect.top > guideRect.top && rect.top < view.innerHeight
      ? rect.top : view.innerHeight;
    for (const element of guideContainers(guide, view)) {
      if (!visibleBox(element, view)) continue;
      const bounds = element.getBoundingClientRect();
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
