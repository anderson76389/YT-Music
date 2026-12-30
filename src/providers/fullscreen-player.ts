/** Controls stay on screen this long after the last mouse or key activity. */
export const CONTROLS_IDLE_MS = 2500;

const ROOT_MARKER = 'data-ytmd-video-fullscreen';
const CONTROLS_MARKER = 'data-ytmd-fullscreen-controls';

/** YouTube Music keeps its own state, separate from the browser's. */
export function isPlayerFullscreen(doc: Document): boolean {
  return doc.querySelector('ytmusic-player')?.getAttribute('player-ui-state') === 'FULLSCREEN' ||
    !!doc.querySelector('ytmusic-player-bar')?.hasAttribute('player-fullscreened');
}

export function isVideoFullscreen(doc: Document): boolean {
  return !!doc.fullscreenElement || isPlayerFullscreen(doc);
}

type Options = {
  /** Leave the F11 fullscreen of the window itself, when there is one. */
  leaveWindowFullscreen?: () => void;
  onExitRequest?: (exit: () => void) => void;
};

/**
 * Guarantees a way out of the fullscreen player: a visible button, Escape,
 * and a reconciliation when only one of the two fullscreen states has ended.
 */
export function setupFullscreenPlayer(doc: Document = document, options: Options = {}): () => void {
  const view = doc.defaultView!;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let observed: Element[] = [];

  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'ytmd-exit-fullscreen';
  button.textContent = 'Quitter le plein écran (Échap)';

  const hideControls = () => doc.documentElement.removeAttribute(CONTROLS_MARKER);
  const showControls = () => {
    if (!active) return;
    doc.documentElement.setAttribute(CONTROLS_MARKER, '');
    clearTimeout(idle);
    idle = setTimeout(hideControls, CONTROLS_IDLE_MS);
  };

  // The browser may have left fullscreen while the page still shows its
  // fullscreen player. Its native button resets that remaining state.
  const reconcile = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!doc.fullscreenElement && isPlayerFullscreen(doc)) {
        doc.querySelector<HTMLElement>('.exit-fullscreen-button')?.click();
      }
    }, 300);
  };

  const exit = () => {
    if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => {});
    reconcile();
  };

  const sync = () => {
    const player = doc.querySelector('ytmusic-player');
    const bar = doc.querySelector('ytmusic-player-bar');
    const next = [player, bar].filter((element): element is Element => !!element);
    if (next.length !== observed.length || next.some((element, index) => element !== observed[index])) {
      observer.disconnect();
      observed = next;
      if (player) observer.observe(player, { attributeFilter: ['player-ui-state'] });
      if (bar) observer.observe(bar, { attributeFilter: ['player-fullscreened'] });
    }
    const fullscreen = isVideoFullscreen(doc);
    // Only descendants of the fullscreen element are painted.
    const host = doc.fullscreenElement ?? doc.body;
    if (fullscreen && button.parentElement !== host) host.append(button);
    if (fullscreen === active) return;
    active = fullscreen;
    doc.documentElement.toggleAttribute(ROOT_MARKER, active);
    if (active) {
      showControls();
    } else {
      clearTimeout(idle);
      hideControls();
      button.remove();
    }
  };
  const observer = new view.MutationObserver(sync);

  const onFullscreenChange = () => {
    sync();
    if (!doc.fullscreenElement) reconcile();
  };
  const onKey = (event: KeyboardEvent) => {
    showControls();
    // Runs before the page, which may otherwise swallow Escape.
    if (event.key === 'Escape' && isVideoFullscreen(doc)) exit();
  };
  const onUnhandledKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !active) options.leaveWindowFullscreen?.();
  };
  const onButton = (event: Event) => {
    event.stopPropagation();
    exit();
  };

  button.addEventListener('click', onButton);
  const activity = ['mousemove', 'mousedown', 'wheel', 'touchstart'] as const;
  const onActivity = (event: Event) => {
    // Layout changes can emit a move while the mouse stands still.
    const { movementX, movementY } = event as MouseEvent;
    if (event.type === 'mousemove' && movementX === 0 && movementY === 0) return;
    showControls();
  };
  for (const name of activity) view.addEventListener(name, onActivity, { capture: true, passive: true });
  view.addEventListener('keydown', onKey, true);
  view.addEventListener('keydown', onUnhandledKey);
  view.addEventListener('yt-navigate-finish', sync);
  // A replaced player announces itself through its media events.
  doc.addEventListener('loadedmetadata', sync, true);
  doc.addEventListener('fullscreenchange', onFullscreenChange);
  options.onExitRequest?.(exit);
  sync();

  return () => {
    clearTimeout(idle);
    clearTimeout(settle);
    observer.disconnect();
    button.remove();
    hideControls();
    doc.documentElement.removeAttribute(ROOT_MARKER);
    for (const name of activity) view.removeEventListener(name, onActivity, true);
    view.removeEventListener('keydown', onKey, true);
    view.removeEventListener('keydown', onUnhandledKey);
    view.removeEventListener('yt-navigate-finish', sync);
    doc.removeEventListener('loadedmetadata', sync, true);
    doc.removeEventListener('fullscreenchange', onFullscreenChange);
  };
}
