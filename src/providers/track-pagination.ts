import { isHistoryPath } from './sidebar-polish';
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

// Keep the work per paint small on a busy machine. A stamp can look cheap
// synchronously but trigger a full style recalculation after returning.
// While idle, two rows amortize that cost. Motion uses a single row.
export function nextTrackBatch(previous: number, elapsedMs: number): number {
  if (elapsedMs > 65) return Math.max(2, previous - 1);
  if (elapsedMs < 28) return Math.min(4, previous + 1);
  return previous;
}

export function paceContinuations(initialList: Element): void {
  const view = initialList.ownerDocument.defaultView;
  if (!view?.requestAnimationFrame) return;
  const request = view.requestAnimationFrame.bind(view);
  const now = () => view.performance.now();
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
    // Days often end with fewer than 24 songs. Keep tiny edits native.
    const history = isHistoryPath(list.ownerDocument.location?.pathname ?? '');
    if (!change || batch?.length !== 1 || !Array.isArray(change.removed) ||
        change.removed.length !== 1 || !change.removed[0]?.continuationItemRenderer ||
        !Number.isInteger(change.index) || change.index < 1 ||
        !Number.isInteger(change.addedCount) || change.addedCount < (history ? 6 : 24) || change.addedCount > 128 ||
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
    // A native call can already use the entire frame on a busy history.
    // Probe one row, leaving time for style/layout and the glass effect.
    let batchSize = history ? 1 : 2;
    let cheapFrames = 0;
    let lastInput = -Infinity;
    let lastAppend = now();
    let direction = 0;
    const next = () => {
      frame = undefined;
      if (!active) return;
      if (!isCurrent()) return cancel();
      if (!list.isConnected || list.ownerDocument.hidden) return drain();
      const start = now();
      if (motion) {
        direction = motion;
        lastInput = start;
        motion = 0;
      }
      // A wheel gesture spans multiple paints. Avoid bursting between
      // notches and yield when scrolling away from the newly added tracks.
      const moving = start - lastInput < 85;
      if (moving && direction < 0 && start - lastAppend < 240) {
        frame = request(next);
        return;
      }
      lastAppend = start;
      const count = moving ? 1 : batchSize;
      append(count);
      const stampMs = history ? now() - start : 0;
      if (!active) return;
      frame = request(() => {
        if (!active) return;
        const elapsed = now() - start;
        if (history) {
          // React to a single missed paint. Require headroom on successive
          // frames before increasing the batch again, even after scrolling.
          if (moving || motion || elapsed > 20 || stampMs > 8) {
            batchSize = 1;
            cheapFrames = 0;
          } else {
            const projectedMs = stampMs * (count + 1) / count;
            cheapFrames = projectedMs <= 8 ? cheapFrames + 1 : 0;
            if (cheapFrames >= 2) {
              batchSize = Math.min(4, count + 1);
              cheapFrames = 0;
            }
          }
        } else if (!moving) batchSize = nextTrackBatch(batchSize, elapsed);
        if (moving || motion || elapsed > 40) afterPaint();
        else next();
      });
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
