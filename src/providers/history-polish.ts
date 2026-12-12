import { formatHistoryDate } from './history-dates';
import { isHistoryPath } from './sidebar-polish';

const SHELVES = 'ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer';
const HEADER = '#header #title, #title.ytmusic-shelf-renderer, #title.ytmusic-playlist-shelf-renderer, h2, h3';

export function polishHistoryShelf(shelf: Element, now = new Date()): void {
  const header = shelf.querySelector<HTMLElement>(HEADER);
  if (!header) return;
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
  // Offscreen groups can skip paint/layout; leave native continuation
  // items and the focused group to YouTube's own layout machinery.
  shelf.toggleAttribute('data-ytmd-history-shelf', true);
}

/** Observe only the history's browse content, and batch new shelves.
 * The native account history and all actions/pagination stay intact. */
export function setupHistoryPolish(doc: Document = document): () => void {
  let root: Element | null = null;
  let frame: number | undefined;
  let routeObserver: MutationObserver | undefined;
  const pending = new Set<Element>();
  const flush = () => {
    frame = undefined;
    if (!isHistoryPath(window.location.pathname)) { pending.clear(); return; }
    for (const shelf of pending) if (shelf.isConnected && root?.contains(shelf)) polishHistoryShelf(shelf);
    pending.clear();
  };
  const collect = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    if (!element) return;
    const shelf = element.closest(SHELVES);
    if (shelf) pending.add(shelf);
    if (!element.childElementCount) return;
    element.querySelectorAll(SHELVES).forEach((item) => pending.add(item));
  };
  const schedule = () => {
    if (frame === undefined && pending.size) frame = requestAnimationFrame(flush);
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      // Ignore ordinary row/thumbnail updates and process added headings/groups.
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest(HEADER)) collect(target);
      for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(SHELVES) || node.querySelector(SHELVES) ||
            node.matches(HEADER) || node.querySelector(HEADER))) collect(node);
      }
    }
    schedule();
  });
  const attach = () => {
    const enabled = isHistoryPath(window.location.pathname);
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
      if (!routeObserver) routeObserver = new MutationObserver(attach);
      routeObserver.observe(doc.documentElement, { childList: true, subtree: true });
      return;
    }
    routeObserver?.disconnect();
    if (next !== root) {
      observer.disconnect();
      pending.clear();
      root = next;
      collect(root);
      observer.observe(root, { childList: true, subtree: true, characterData: true });
      schedule();
    }
  };
  window.addEventListener('yt-navigate-finish', attach);
  window.addEventListener('popstate', attach);
  attach();
  return () => {
    observer.disconnect();
    routeObserver?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    pending.clear();
    doc.documentElement.removeAttribute('data-ytmd-history-page');
    window.removeEventListener('yt-navigate-finish', attach);
    window.removeEventListener('popstate', attach);
  };
}
