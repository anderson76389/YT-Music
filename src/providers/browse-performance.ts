import { BROWSE_ITEMS } from './relevant-mutations';
import { isHistoryPath } from './sidebar-polish';

const TRACK = 'ytmusic-responsive-list-item-renderer';
// One medium shelf replaces up to 64 independent display locks. Larger
// batches cost too much to reveal in one frame on slower machines.
const MAX_GROUP_ROWS = 64;

// Count only direct native rows. Never read layout, wrap children, or defer a
// pagination sentinel. Keep unusually large shelves on the per-row CSS fallback.
export function updateTrackGroup(list: Element, marker: string): void {
  let rows = 0;
  if (list.childElementCount <= MAX_GROUP_ROWS + 2) {
    for (const child of list.children) {
      if (child.localName === TRACK && !child.hasAttribute('hidden')) rows++;
      else if (!child.matches('template, dom-repeat')) {
        rows = 0;
        break;
      }
    }
  }
  if (rows < 2 || rows > MAX_GROUP_ROWS) {
    list.removeAttribute(marker);
    return;
  }
  const estimate = String(rows * 56);
  if (list.getAttribute(marker) !== estimate) list.setAttribute(marker, estimate);
}

const LIST = ':is(ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer) > #contents';
const CAROUSEL = 'ytmusic-carousel-shelf-renderer';
const GROUP = LIST + ', ' + CAROUSEL;
const ITEM = BROWSE_ITEMS + ', ' + CAROUSEL;
const MARKER = 'data-ytmd-list-height';
const SCROLLING = 'data-ytmd-browse-scrolling';
const SURFACE = 'ytmusic-app-layout, #main-panel, #content, #page-manager, #browse-page, #search-page, ytmusic-section-list-renderer, ytmusic-carousel, ytmusic-guide-renderer, ytmusic-player-queue, #queue';

/** History has its own date/scroll controller. Elsewhere only watch the
 * active content, never the entire document or individual song attributes. */
export function setupBrowsePerformance(doc: Document = document): () => void {
  const view = doc.defaultView ?? window;
  let root: Element | null = null;
  let frame: number | undefined;
  let idle: number | undefined;
  const lists = new Set<Element>();
  const flush = () => {
    frame = undefined;
    for (const list of lists) {
      if (root?.contains(list) && list.matches(LIST)) updateTrackGroup(list, MARKER);
    }
    lists.clear();
  };
  const schedule = () => {
    if (frame === undefined && lists.size) frame = view.requestAnimationFrame(flush);
  };
  // Only defer a carousel once Chromium has supplied its real size. There
  // is no guessed card width, synchronous measurement or horizontal rewrite.
  const sizes = new view.ResizeObserver(entries => {
    for (const entry of entries) {
      const height = entry.contentRect.height;
      if (!root?.contains(entry.target)) {
        sizes.unobserve(entry.target);
        continue;
      }
      if (height < 100) continue;
      sizes.unobserve(entry.target);
      entry.target.setAttribute('data-ytmd-carousel-height', String(height));
    }
  });
  const register = (element: Element) => {
    if (element.matches(LIST)) lists.add(element);
    else if (!element.hasAttribute('data-ytmd-carousel-height')) sizes.observe(element);
  };
  const collect = (element: Element) => {
    if (element.matches(BROWSE_ITEMS)) return;
    if (element.matches(GROUP)) register(element);
    else if (element.childElementCount) element.querySelectorAll(GROUP).forEach(register);
  };
  const observer = new view.MutationObserver(records => {
    for (const record of records) {
      const target = record.target as Element;
      if (target.id === 'contents' && target.matches(LIST)) {
        lists.add(target);
        continue;
      }
      if (!record.addedNodes.length || target.closest(ITEM)) continue;
      for (const node of record.addedNodes) if (node instanceof view.Element) collect(node);
    }
    schedule();
  });
  const restore = () => {
    idle = undefined;
    doc.documentElement.removeAttribute(SCROLLING);
  };
  const scroll = (event: Event) => {
    const target = event.target;
    if (target !== doc && (!(target instanceof view.Element) ||
        (!target.closest(SURFACE) && !target.contains(root)))) return;
    if (idle === undefined) doc.documentElement.setAttribute(SCROLLING, '');
    else view.clearTimeout(idle);
    idle = view.setTimeout(restore, 150);
  };
  const detach = () => {
    doc.removeEventListener('scroll', scroll, true);
    observer.disconnect();
    sizes.disconnect();
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
    if (idle !== undefined) view.clearTimeout(idle);
    restore();
    lists.clear();
    root = null;
  };
  const attach = () => {
    if (isHistoryPath(view.location.pathname)) {
      detach();
      return;
    }
    const next = doc.getElementById('page-manager') ??
      doc.querySelector('#search-page:not([hidden]), #browse-page:not([hidden]), ytmusic-browse-response:not([hidden])');
    // A persistent page manager already reports additions through its observer.
    if (root && next === root) return;
    detach();
    doc.addEventListener('scroll', scroll, { capture: true, passive: true });
    root = next;
    if (!root) return;
    collect(root);
    observer.observe(root, { subtree: true, childList: true });
    schedule();
  };
  view.addEventListener('yt-navigate-finish', attach);
  view.addEventListener('popstate', attach);
  attach();
  return () => {
    view.removeEventListener('yt-navigate-finish', attach);
    view.removeEventListener('popstate', attach);
    detach();
  };
}
