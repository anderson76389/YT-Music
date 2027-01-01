import { currentTransportApi, navigateTrack } from './transport-controls';
import { getThumbnailPlayingState } from './windows-thumbnail-state';

import type { GetState, RepeatMode } from '@/types/datahost-get-state';

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  close: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
  shuffle: 'M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z',
  previous: 'M6 5h2v14H6zm3 7 10-7v14z',
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zm6 0h4v14h-4z',
  next: 'M16 5h2v14h-2zM5 5l10 7-10 7z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z',
};

type NativeBar = HTMLElement & {
  queue?: { shuffle?: () => void };
  onRepeatButtonClick?: () => void;
  getState?: () => GetState;
};

const nativeBar = (doc: Document) => doc.querySelector<NativeBar>('ytmusic-player-bar');

function clickNative(bar: NativeBar | null, selector: string): boolean {
  const element = bar?.querySelector<HTMLElement>(selector);
  if (!element) return false;
  // Listeners can be on the wrapper or the inner button: the click bubbles.
  (element.querySelector<HTMLElement>('button') ?? element).click();
  return true;
}

export function toggleShuffle(doc: Document): void {
  const bar = nativeBar(doc);
  if (!clickNative(bar, '.shuffle')) bar?.queue?.shuffle?.();
}

export function cycleRepeat(doc: Document): void {
  const bar = nativeBar(doc);
  if (typeof bar?.onRepeatButtonClick === 'function') bar.onRepeatButtonClick();
  else clickNative(bar, '.repeat');
}

function repeatMode(doc: Document): RepeatMode {
  try {
    return nativeBar(doc)?.getState?.().queue.repeatMode ?? 'NONE';
  } catch {
    return 'NONE';
  }
}

export function currentMedia(doc: Document): HTMLVideoElement | null {
  return doc.querySelector<HTMLVideoElement>('#movie_player video') ?? doc.querySelector('video');
}

export function isMediaPlaying(doc: Document): boolean {
  const media = currentMedia(doc);
  let state: number | undefined;
  try { state = currentTransportApi(doc)?.getPlayerState?.(); } catch { /* use the media element */ }
  return getThumbnailPlayingState(state, media?.paused ?? true, media?.ended ?? false);
}

export function formatTime(value: number): string {
  const total = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** YouTube Music does not show its own player bar over a fullscreen video,
 * so these controls drive the same native commands. */
export function createFullscreenControls(doc: Document, onExit: () => void) {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };
  const button = (name: string, label: string, icon: string, action: () => void) => {
    const node = element('button', `ytmd-fullscreen-${name}`);
    node.type = 'button';
    // Styled from this label: a native title is always drawn white by Windows.
    node.setAttribute('aria-label', label);
    // The page policy forbids innerHTML.
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', icon);
    svg.append(path);
    node.append(svg);
    // Keep the focus on the page: Space must still mean pause.
    node.addEventListener('mousedown', (event) => event.preventDefault());
    node.addEventListener('click', () => {
      action();
      update();
      // The native state follows asynchronously.
      setTimeout(update, 200);
    });
    return node;
  };
  const label = (node: HTMLElement, text: string) => {
    if (node.getAttribute('aria-label') !== text) node.setAttribute('aria-label', text);
  };

  const root = element('div', 'ytmd-fullscreen-ui');
  const bar = element('div', 'ytmd-fullscreen-bar');
  const timeline = element('div', 'ytmd-fullscreen-timeline');
  const buttons = element('div', 'ytmd-fullscreen-buttons');
  const elapsed = element('span', 'ytmd-fullscreen-elapsed');
  const duration = element('span', 'ytmd-fullscreen-duration');
  const seek = element('input', 'ytmd-fullscreen-seek');
  seek.type = 'range';
  seek.min = '0';
  seek.step = '1';
  seek.setAttribute('aria-label', 'Position dans la vidéo');

  const close = button('close', 'Quitter le plein écran (Échap)', ICONS.close, onExit);
  const shuffle = button('shuffle', 'Lecture aléatoire', ICONS.shuffle, () => toggleShuffle(doc));
  const previous = button('previous', 'Précédent', ICONS.previous, () => { navigateTrack(doc, 'previous'); });
  const play = button('play', 'Lecture', ICONS.play, () => {
    const api = currentTransportApi(doc);
    if (isMediaPlaying(doc)) api?.pauseVideo?.();
    else api?.playVideo?.();
  });
  const next = button('next', 'Suivant', ICONS.next, () => { navigateTrack(doc, 'next'); });
  const repeat = button('repeat', 'Répéter', ICONS.repeat, () => cycleRepeat(doc));

  timeline.append(elapsed, seek, duration);
  buttons.append(shuffle, previous, play, next, repeat);
  bar.append(timeline, buttons);
  root.append(close, bar);

  let seeking = false;
  seek.addEventListener('input', () => {
    seeking = true;
    elapsed.textContent = formatTime(Number(seek.value));
    seek.style.setProperty('--progress', `${(Number(seek.value) / (Number(seek.max) || 1)) * 100}%`);
  });
  seek.addEventListener('change', () => {
    seeking = false;
    const media = currentMedia(doc);
    const api = currentTransportApi(doc);
    if (api?.seekTo) api.seekTo(Number(seek.value));
    else if (media) media.currentTime = Number(seek.value);
    seek.blur();
  });
  // A click on a control is not a click on the video behind it.
  for (const name of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
    root.addEventListener(name, (event) => event.stopPropagation());
  }

  function update() {
    if (!root.isConnected) return;
    const playing = isMediaPlaying(doc);
    label(play, playing ? 'Pause' : 'Lecture');
    play.querySelector('path')!.setAttribute('d', playing ? ICONS.pause : ICONS.play);

    const shuffled = !!nativeBar(doc)?.hasAttribute('shuffle-on');
    shuffle.setAttribute('aria-pressed', String(shuffled));
    const mode = repeatMode(doc);
    repeat.setAttribute('aria-pressed', String(mode !== 'NONE'));
    repeat.toggleAttribute('data-one', mode === 'ONE');
    label(repeat, mode === 'ONE' ? 'Répéter le titre' : mode === 'ALL' ? 'Répéter la file' : 'Répéter');

    const media = currentMedia(doc);
    const api = currentTransportApi(doc);
    const total = api?.getDuration?.() || media?.duration || 0;
    const length = Number.isFinite(total) ? total : 0;
    duration.textContent = formatTime(length);
    seek.max = String(Math.floor(length));
    seek.disabled = length <= 0;
    if (seeking) return;
    const position = api?.getCurrentTime?.() ?? media?.currentTime ?? 0;
    seek.value = String(Math.floor(position));
    elapsed.textContent = formatTime(position);
    seek.style.setProperty('--progress', `${length ? Math.min(100, (position / length) * 100) : 0}%`);
  }

  return {
    root,
    update,
    /** The position is being dragged. */
    inUse: () => seeking,
  };
}
