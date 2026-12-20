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
  stampDomArraySplices_(path: string, key: string, changes: Changes): unknown;
};
const hooked = new WeakSet<Shelf>();
const track = 'ytmusic-responsive-list-item-renderer';
const marker = 'ytmusic-continuation-item-renderer';

export function paceContinuations(list: Element): void {
  const view = list.ownerDocument.defaultView;
  if (!view?.requestAnimationFrame) return;
  const request = view.requestAnimationFrame.bind(view);
  const ElementClass = view.Element;
  const cancelFrame = view.cancelAnimationFrame.bind(view);
  const host = list.closest('ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer');
  const controller = (host as (Element & { polymerController?: Shelf }) | null)?.polymerController;
  if (!controller || hooked.has(controller) ||
      typeof controller.getStampContainer_ !== 'function') return;
  const original = controller.stampDomArraySplices_;
  if (typeof original !== 'function' || original.length !== 3) return;
  let finish: (() => void) | undefined;

  function stamp(this: Shelf, path: string, key: string, changes: Changes) {
    const args = arguments;
    const native = () => Reflect.apply(original, this, args);
    if (this !== controller || path !== 'data.contents' || key !== 'contents') return native();
    // Another native edit (sort, reorder or remove) needs a complete list.
    finish?.();
    if (args.length !== 3) return native();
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
    let movingBack = false;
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
      movingBack = surface === lastSurface && top < previousTop;
      lastSurface = surface;
      previousTop = top;
    };
    const showAll = () => {
      list.removeAttribute('data-ytmd-loading-tracks');
      list.ownerDocument.removeEventListener('keydown', showAll, true);
      list.removeEventListener('focusin', showAll);
    };
    const cancel = () => {
      showAll();
      finish = undefined;
      active = false;
      if (frame !== undefined) cancelFrame(frame);
      list.ownerDocument.removeEventListener('scroll', onScroll, true);
      list.ownerDocument.removeEventListener('visibilitychange', drain);
    };
    const append = (flush: boolean) => {
      const count = flush ? end - index : 1;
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
    const drain = () => {
      if (!active) return;
      if (this.data?.contents !== change.object) cancel();
      else append(true);
    };
    let skipped = false;
    const next = () => {
      frame = undefined;
      if (!active) return;
      if (this.data?.contents !== change.object) return cancel();
      if (!list.isConnected || list.ownerDocument.hidden) return drain();
      // scheduler.yield() can dispatch several expensive stamps before a
      // paint. Cap this at one per animation frame and leave alternate frames
      // free during reverse scrolling, without starving the continuation.
      if (movingBack && !skipped) {
        skipped = true;
      } else {
        skipped = false;
        append(false);
      }
      movingBack = false;
      if (active) frame = request(next);
    };
    // Do not constrain keyboard navigation or leave rows hidden after load.
    if (!list.contains(list.ownerDocument.activeElement)) {
      list.setAttribute('data-ytmd-loading-tracks', '');
      list.ownerDocument.addEventListener('keydown', showAll, true);
      list.addEventListener('focusin', showAll);
    }
    finish = drain;
    list.ownerDocument.addEventListener('scroll', onScroll, { passive: true, capture: true });
    list.ownerDocument.addEventListener('visibilitychange', drain);
    // Remove the old continuation immediately. Defer the second row to a
    // separate paint even when the network reply ran just before vsync.
    append(false);
    if (active) frame = request(() => {
      if (active) frame = request(next);
    });
  }

  if (Reflect.defineProperty(controller, 'stampDomArraySplices_', {
    value: stamp, writable: true, configurable: true,
  })) hooked.add(controller);
}
