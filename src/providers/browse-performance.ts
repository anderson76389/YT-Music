import { BROWSE_ITEMS } from './relevant-mutations';
import { isHistoryPath } from './sidebar-polish';
import { paceContinuations } from './track-pagination';
import { optimizeTrackRendering } from './track-rendering';

const TRACK = 'ytmusic-responsive-list-item-renderer';
// One medium shelf replaces up to 64 independent display locks. Larger
// batches cost too much to reveal in one frame on slower machines.
const MAX_LIST_ROWS = 64;

// Count only direct native rows. Never read layout, wrap children, or defer a
// pagination sentinel. Keep unusually large shelves on the per-row CSS fallback.
export function updateTrackGroup(list: Element, marker: string): void {
  // One existing row is enough to recognize the native controller for
  // subsequent batches. No per-track listeners or changes to the site data.
  const first = list.firstElementChild;
  if (first?.localName === TRACK) optimizeTrackRendering(first);
  // A short history shelf can grow past the grouping threshold midway
  // through a continuation. Keep one rendering mode until the final stamp.
  if (list.hasAttribute('data-ytmd-loading-tracks')) {
    if (list.hasAttribute(marker)) list.removeAttribute(marker);
    return;
  }
  let rows = 0;
  if (list.childElementCount <= MAX_LIST_ROWS + 2) {
    for (const child of list.children) {
      if (child.localName === TRACK && !child.hasAttribute('hidden')) rows++;
      else if (!child.matches('template, dom-repeat')) {
        rows = 0;
        break;
      }
    }
  }
  if (rows < 2 || rows > MAX_LIST_ROWS) {
    if (list.hasAttribute(marker)) list.removeAttribute(marker);
    return;
  }
  const estimate = String(rows * 56);
  if (list.getAttribute(marker) !== estimate) list.setAttribute(marker, estimate);
}

// The desktop two-column layout inserts a wrapper between the shelf and
// #contents. Keep the match shallow so nested menus never become track groups.
const SHELF = ':is(ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer)';
export const TRACK_LIST = `${SHELF} > #contents, ${SHELF} > div > #contents`;
const CAROUSEL = 'ytmusic-carousel-shelf-renderer';
const ITEM = BROWSE_ITEMS + ', ' + CAROUSEL;
const MARKER = 'data-ytmd-list-height';

// Limit compositor hints to the viewport plus a margin for fast wheel input.
// Keep native content-visibility:auto for find, keyboard and accessibility.
// Reuse the existing child-list observers for pagination and removal.
export function createTrackViewport(doc: Document) {
  const view = doc.defaultView ?? window;
  const near = 'data-ytmd-near';
  const tracked = new WeakSet<Element>();
  // The actual scroll port can be #content or #layout. rootMargin alone
  // is clipped by a nested scroll port.
  const margin = { rootMargin: '540px 0px', scrollMargin: '360px 0px' };
  const observer = new view.IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (tracked.has(target)) target.toggleAttribute(near, isIntersecting);
    }
  }, margin);
  const register = (el: Element) => {
    if (el.localName !== TRACK || tracked.has(el)) return;
    tracked.add(el);
    observer.observe(el);
  };
  const release = (el: Element) => {
    if (!tracked.delete(el)) return;
    observer.unobserve(el);
    el.removeAttribute(near);
  };
  const lists = new Set<Element>();
  const stop = (list: Element) => {
    lists.delete(list);
    for (const row of list.children) release(row);
  };
  return {
    sync(list: Element) {
      // A history day can start below the grouping threshold but already
      // contain a continuation. Observe it before the first large append.
      const continuing = list.lastElementChild?.localName === 'ytmusic-continuation-item-renderer';
      if (list.childElementCount <= MAX_LIST_ROWS && !continuing &&
          !list.hasAttribute('data-ytmd-loading-tracks')) {
        if (lists.has(list)) stop(list);
        return;
      }
      if (continuing) paceContinuations(list);
      if (lists.has(list)) return;
      for (const row of list.children) register(row);
      lists.add(list);
    },
    changed(list: Element, record: MutationRecord) {
      if (!lists.has(list)) return;
      for (const node of record.removedNodes) {
        if (node instanceof view.Element && (!node.parentElement || !lists.has(node.parentElement))) release(node);
      }
      for (const node of record.addedNodes) {
        if (node instanceof view.Element && node.parentElement === list) register(node);
      }
    },
    prune() {
      for (const list of lists) if (!list.isConnected) stop(list);
    },
    clear() {
      for (const list of lists) stop(list);
      observer.disconnect();
    },
  };
}

// Register before DOMContentLoaded. A direct playlist URL can already have
// 100 populated rows by the time translations and plugins have loaded.
export function prepareTrackRendering(doc: Document = document): void {
  void doc.defaultView?.customElements.whenDefined(TRACK).then(() => {
    const row = doc.querySelector(TRACK) ?? doc.createElement(TRACK);
    optimizeTrackRendering(row);
  }).catch(() => {
    // Older versions only initialize Polymer when attached to a shelf.
  });
}

/** History has its own date/list controller. Elsewhere only watch the
 * active content, never the entire document or individual song attributes. */
export function setupBrowsePerformance(doc: Document = document): () => void {
  const view = doc.defaultView ?? window;
  let root: Element | null = null;
  let frame: number | undefined;
  const lists = new Set<Element>();
  const viewport = createTrackViewport(doc);
  const flush = () => {
    frame = undefined;
    for (const list of lists) {
      if (root?.contains(list) && list.matches(TRACK_LIST)) {
        updateTrackGroup(list, MARKER);
        viewport.sync(list);
      }
    }
    lists.clear();
  };
  const schedule = () => {
    if (frame === undefined && lists.size) frame = view.requestAnimationFrame(flush);
  };
  const register = (element: Element) => lists.add(element);
  const collect = (element: Element) => {
    if (element.matches(ITEM)) return;
    if (element.matches(TRACK_LIST)) register(element);
    else if (element.childElementCount) element.querySelectorAll(TRACK_LIST).forEach(register);
  };
  const observer = new view.MutationObserver(records => {
    viewport.prune();
    for (const record of records) {
      const target = record.target as Element;
      if (target.id === 'contents' && target.matches(TRACK_LIST)) {
        viewport.changed(target, record);
        lists.add(target);
        continue;
      }
      if (!record.addedNodes.length || target.closest(ITEM)) continue;
      for (const node of record.addedNodes) if (node instanceof view.Element) collect(node);
    }
    schedule();
  });
  const detach = () => {
    observer.disconnect();
    viewport.clear();
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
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
