import { formatHistoryDate } from './history-dates';
import { BROWSE_ITEMS } from './relevant-mutations';
import { isHistoryPath } from './sidebar-polish';

const SHELVES = 'ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer';
const HEADER = '#header #title, #title.ytmusic-shelf-renderer, #title.ytmusic-playlist-shelf-renderer, h2, h3';

export function polishHistoryShelf(shelf: Element, now = new Date()): void {
  const header = shelf.querySelector<HTMLElement>(HEADER);
  if (!header || header.closest(BROWSE_ITEMS)) return;
  const time = header.matches('time[datetime]') ? header : header.querySelector('time[datetime]');
  const label = time ?? header;
  const original = label.textContent?.trim() ?? '';
  // YouTube often nests the text inside a span. Replace only a single text
  // node, preserving custom elements, links, event handlers and markup.
  const textNodes: Node[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3 && node.textContent?.trim()) textNodes.push(node);
    else node.childNodes.forEach(walk);
  };
  if (!label.matches('a, button') && !label.querySelector('a, button, [role="button"]')) {
    walk(label);
    const datetime = time?.getAttribute('datetime') ?? header.getAttribute('data-date') ?? undefined;
    const formatted = formatHistoryDate(original, now, datetime);
    if (formatted && formatted !== original && textNodes.length === 1) textNodes[0].nodeValue = formatted;
  }
  // Mark the group without touching track rows or pagination.
  shelf.toggleAttribute('data-ytmd-history-shelf', true);
}

/** Observe only the history's browse content, and batch new shelves.
 * The native account history and all actions/pagination stay intact. */
export function setupHistoryPolish(doc: Document = document): () => void {
  const view = doc.defaultView ?? window;
  let root: Element | null = null;
  let frame: number | undefined;
  let routeObserver: MutationObserver | undefined;
  const pending = new Set<Element>();
  const flush = () => {
    frame = undefined;
    if (!isHistoryPath(view.location.pathname)) { pending.clear(); return; }
    for (const shelf of pending) if (shelf.isConnected && root?.contains(shelf)) polishHistoryShelf(shelf);
    pending.clear();
  };
  const collectShelves = (element: Element) => {
    if (element.matches(SHELVES)) pending.add(element);
    else if (element.childElementCount) {
      element.querySelectorAll(SHELVES).forEach((item) => pending.add(item));
    }
  };
  const schedule = () => {
    if (frame === undefined && pending.size) frame = view.requestAnimationFrame(flush);
  };
  const observer = new view.MutationObserver((records) => {
    for (const record of records) {
      const target = record.target instanceof view.Element ? record.target : record.target.parentElement;
      if (!target || target.closest(BROWSE_ITEMS)) continue;

      // A day can arrive as a complete shelf or receive its title later.
      // Within a shelf only heading changes require reformatting the date.
      const shelf = target.closest(SHELVES);
      if (shelf && target.closest(HEADER)) {
        pending.add(shelf);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof view.Element) || node.matches(BROWSE_ITEMS)) continue;
        if (!shelf) collectShelves(node);
        else if (node.matches(HEADER) || (node.childElementCount && node.querySelector(HEADER))) {
          pending.add(shelf);
          break;
        }
      }
    }
    schedule();
  });
  const attach = () => {
    const enabled = isHistoryPath(view.location.pathname);
    doc.documentElement.toggleAttribute('data-ytmd-history-page', enabled);
    if (!enabled) {
      observer.disconnect();
      routeObserver?.disconnect();
      root = null;
      pending.clear();
      return;
    }
    const next = doc.querySelector('ytmusic-browse-response:not([hidden]) ytmusic-section-list-renderer') ??
      doc.querySelector('#browse-page:not([hidden]) ytmusic-section-list-renderer') ??
      doc.querySelector('ytmusic-browse-response:not([hidden])');
    if (!next) {
      observer.disconnect();
      root = null;
      pending.clear();
      if (!routeObserver) routeObserver = new view.MutationObserver(attach);
      routeObserver.observe(doc.documentElement, { childList: true, subtree: true });
      return;
    }
    routeObserver?.disconnect();
    if (next !== root) {
      observer.disconnect();
      pending.clear();
      root = next;
      collectShelves(root);
      observer.observe(root, { childList: true, subtree: true, characterData: true });
      schedule();
    }
  };
  view.addEventListener('yt-navigate-finish', attach);
  view.addEventListener('popstate', attach);
  attach();
  return () => {
    observer.disconnect();
    routeObserver?.disconnect();
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    pending.clear();
    doc.documentElement.removeAttribute('data-ytmd-history-page');
    view.removeEventListener('yt-navigate-finish', attach);
    view.removeEventListener('popstate', attach);
  };
}
