import { deferNewOverlay } from './track-rendering';

// YouTube normally replaces one continuation marker with up to 100 tracks
// synchronously. Restrict pacing to that exact append on a verified shelf.
// All nodes, event handlers and menus are still created by the native stamper.
type Item = { musicResponsiveListItemRenderer?: unknown; continuationItemRenderer?: unknown };
type Change = { index: number; addedCount: number; object: Item[]; removed: Item[] };
type Changes = { indexSplices?: Change[] };
type Shelf = {
  data?: { contents?: Item[] };
  stampDom?: Record<string, { events?: boolean }>;
  getStampContainer_?(key: string): Element;
  stampDomArraySplices_: (this: Shelf, path: string, key: string, changes: Changes) => unknown;
};
const containers = new WeakMap<Shelf, Element>();
const track = 'ytmusic-responsive-list-item-renderer';
const marker = 'ytmusic-continuation-item-renderer';

export function paceContinuations(initialList: Element): void {
  const view = initialList.ownerDocument.defaultView;
  if (!view?.requestAnimationFrame) return;
  const request = view.requestAnimationFrame.bind(view);
  const ElementClass = view.Element;
  const cancelFrame = view.cancelAnimationFrame.bind(view);
  const host = initialList.closest('ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer');
  const controller = (host as (Element & { polymerController?: Shelf }) | null)?.polymerController;
  if (!controller || typeof controller.getStampContainer_ !== 'function') return;
  if (containers.has(controller)) {
    containers.set(controller, initialList);
    return;
  }
  const original = controller.stampDomArraySplices_;
  if (typeof original !== 'function' || original.length !== 3) return;
  let finish: (() => void) | undefined;

  function stamp(this: Shelf, path: string, key: string, changes: Changes) {
    const args = arguments;
    const native = () => Reflect.apply(original, this, args);
    if (this !== controller || path !== 'data.contents' || key !== 'contents') return native();
    // Another native edit (sort, reorder or remove) needs a complete list.
    finish?.();
    const list = containers.get(controller);
    if (!list || args.length !== 3) return native();
    const batch = changes?.indexSplices;
    const change = batch?.[0];
    const config = this.stampDom?.[path];
    if (!change || batch?.length !== 1 || !Array.isArray(change.removed) ||
        change.removed.length !== 1 || !change.removed[0]?.continuationItemRenderer ||
        !Number.isInteger(change.index) || change.index < 1 ||
        !Number.isInteger(change.addedCount) || change.addedCount < 24 || change.addedCount > 128 ||
        !Array.isArray(change.object) || this.data?.contents !== change.object ||
        config?.events !== true || !Object.getOwnPropertyDescriptor(config, 'events')?.writable ||
        !list.isConnected || list.ownerDocument.hidden ||
        list.childElementCount !== change.index + 1 ||
        list.lastElementChild?.localName !== marker || list.firstElementChild?.localName !== track ||
        this.getStampContainer_?.(key) !== list) return native();

    const end = change.index + change.addedCount;
    if (end !== change.object.length) return native();
    const snapshot = change.object.slice();
    for (let i = change.index; i < end; i++) {
      if (!snapshot[i]?.musicResponsiveListItemRenderer &&
          !(i === end - 1 && snapshot[i]?.continuationItemRenderer)) return native();
    }

    for (let i = change.index; i < end; i++) deferNewOverlay(snapshot[i]?.musicResponsiveListItemRenderer);
    let index = change.index;
    let active = true;
    let frame: number | undefined;
    let motion = 0;
    let lastSurface: Element | undefined;
    let previousTop = 0;
    // Only track the scroll port containing this batch. The queue and guide
    // must not change its cadence. No wheel interception or layout reads.
    const onScroll = (event: Event) => {
      const surface = event.target === list.ownerDocument
        ? list.ownerDocument.scrollingElement
        : event.target;
      if (!(surface instanceof ElementClass) || !surface.contains(list)) return;
      const top = surface.scrollTop;
      motion = surface === lastSurface ? Math.sign(top - previousTop) : 1;
      lastSurface = surface;
      previousTop = top;
    };
    const cancel = () => {
      list.removeAttribute('data-ytmd-loading-tracks');
      finish = undefined;
      active = false;
      if (frame !== undefined) cancelFrame(frame);
      list.ownerDocument.removeEventListener('keydown', onKey, true);
      list.ownerDocument.removeEventListener('scroll', onScroll, true);
      list.ownerDocument.removeEventListener('visibilitychange', drain);
    };
    const append = (limit: number) => {
      const count = Math.min(end - index, limit);
      const part = { ...change, object: snapshot, index, addedCount: count,
        removed: index === change.index ? change.removed : [] };
      index += count;
      if (index === end) cancel();
      const events = config.events;
      try {
        config.events = index === end;
        original.call(this, path, key, { ...changes, indexSplices: [part] });
      } catch (error) {
        cancel();
        throw error;
      } finally {
        config.events = events;
      }
    };
    const isCurrent = () => this.data?.contents === change.object && this.getStampContainer_?.(key) === list;
    const drain = () => {
      if (!active) return;
      if (!isCurrent()) cancel();
      else append(end - index);
    };
    // Chromium computes the destination for End and the find-in-page
    // results from the current DOM. Finish this page before its default
    // keyboard action. Leave text editing and unrelated controls alone.
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !list.isConnected) return;
      const target = event.target;
      if (target instanceof ElementClass && target.closest('input, textarea, select, [contenteditable]')) return;
      if (target instanceof ElementClass && target !== list.ownerDocument.body &&
          !list.contains(target) && !target.contains(list)) return;
      if (event.key === 'End' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f')) drain();
    };
    const afterPaint = () => {
      if (active) frame = request(next);
    };
    let skipped = false;
    const next = () => {
      frame = undefined;
      if (!active) return;
      if (!isCurrent()) return cancel();
      if (!list.isConnected || list.ownerDocument.hidden) return drain();
      // A stamp invalidates styles throughout the shelf. Amortize that
      // cost over a few tracks, and leave the next paint free on wheel
      // input. When moving away from the new music, yield first.
      const yieldFrame = motion < 0 && !skipped;
      const scrolling = motion !== 0;
      motion = 0;
      skipped = yieldFrame;
      if (!yieldFrame) append(scrolling ? 4 : 8);
      if (active) frame = request(scrolling && !yieldFrame ? afterPaint : next);
    };
    // This marker controls grouping only. Existing tracks remain available
    // for pointer, keyboard, accessibility and find-in-page during a load.
    list.setAttribute('data-ytmd-loading-tracks', '');
    finish = drain;
    list.ownerDocument.addEventListener('keydown', onKey, true);
    list.ownerDocument.addEventListener('scroll', onScroll, { passive: true, capture: true });
    list.ownerDocument.addEventListener('visibilitychange', drain);
    // Remove the old continuation immediately. Defer the second row to a
    // separate paint even when the network reply ran just before vsync.
    append(1);
    if (active) frame = request(afterPaint);
  }

  if (Reflect.defineProperty(controller, 'stampDomArraySplices_', {
    value: stamp, writable: true, configurable: true,
  })) containers.set(controller, initialList);
}
