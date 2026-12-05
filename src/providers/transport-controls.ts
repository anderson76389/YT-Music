import type { MusicPlayer } from '@/types/music-player';

type Direction = 'next' | 'previous';
type TransportApi = Partial<Pick<MusicPlayer, 'nextVideo' | 'previousVideo' | 'playVideo' | 'pauseVideo' | 'getPlayerState' | 'setVolume' | 'getVolume' | 'isMuted'>>;
type NativeBar = HTMLElement & {
  onNextButtonClick?: () => void;
  onPreviousButtonClick?: () => void;
  updateVolume?: (volume: number) => void;
};

export function currentTransportApi(doc: Document): TransportApi | null {
  return doc.querySelector('#movie_player') as (HTMLElement & TransportApi) | null;
}

function available(element: Element): boolean {
  if (!element.isConnected || element.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.display !== 'none' && style?.visibility !== 'hidden';
}

function nativeBars(doc: Document): NativeBar[] {
  return Array.from(doc.querySelectorAll<NativeBar>('ytmusic-player-bar')).filter(available);
}

function disabled(element: HTMLElement): boolean {
  return element.hasAttribute('disabled') ||
    element.getAttribute('aria-disabled') === 'true' ||
    Boolean((element as HTMLButtonElement).disabled);
}

/** Resolve the current native controls on every command, including alternate
 * markup and open shadow roots. Never click a hidden stale player or send
 * both a native click and an API skip for the same user action. */
export function navigateTrack(doc: Document, direction: Direction): boolean {
  const selector = direction === 'next'
    ? '.next-button, #next-button, [aria-label="Suivant"], [aria-label="Titre suivant"], [aria-label="Next"], [aria-label="Next track"]'
    : '.previous-button, #previous-button, [aria-label="Précédent"], [aria-label="Titre précédent"], [aria-label="Previous"], [aria-label="Previous track"]';
  const bars = nativeBars(doc);
  let explicitDisabled = false;
  for (const bar of bars) {
    for (const root of [bar, bar.shadowRoot]) {
      if (!root) continue;
      for (const element of root.querySelectorAll<HTMLElement>(selector)) {
        if (!available(element)) continue;
        const button = element.matches('button, tp-yt-paper-icon-button, yt-icon-button, [role="button"]')
          ? element
          : element.querySelector<HTMLElement>('button, [role="button"]') ?? element;
        if (!available(button)) continue;
        if (disabled(element) || disabled(button)) {
          explicitDisabled = true;
          continue;
        }
        try {
          button.click();
          return true;
        } catch { /* native element may have been replaced */ }
      }
    }
  }
  // An explicitly disabled native control is a queue boundary, not a
  // reason to circumvent it with a different method.
  if (explicitDisabled) return false;
  for (const bar of bars) {
    const handler = direction === 'next' ? bar.onNextButtonClick : bar.onPreviousButtonClick;
    if (typeof handler === 'function') {
      try { handler.call(bar); return true; } catch { /* try current API */ }
    }
  }
  const api = currentTransportApi(doc);
  const handler = direction === 'next' ? api?.nextVideo : api?.previousVideo;
  if (typeof handler === 'function') {
    try { handler.call(api); return true; } catch { /* no native navigation available */ }
  }
  return false;
}

export function setTransportVolume(doc: Document, value: number): void {
  if (!Number.isFinite(value)) return;
  const volume = Math.max(0, Math.min(100, value));
  for (const bar of nativeBars(doc)) {
    if (typeof bar.updateVolume === 'function') {
      try { bar.updateVolume(volume); return; } catch { /* try current API */ }
    }
  }
  const api = currentTransportApi(doc);
  if (typeof api?.setVolume === 'function') {
    try { api.setVolume(volume); return; } catch { /* native media fallback */ }
  }
  const video = doc.querySelector('video');
  if (video) video.volume = volume / 100;
}

export function readTransportVolume(doc: Document): { volume: number | null; muted: boolean } {
  const api = currentTransportApi(doc);
  const video = doc.querySelector('video');
  let volume: number | null = null;
  let muted = video?.muted ?? false;
  try {
    const value = api?.getVolume?.();
    if (typeof value === 'number' && Number.isFinite(value)) volume = Math.max(0, Math.min(100, Math.round(value)));
  } catch { /* native media fallback */ }
  try {
    const value = api?.isMuted?.();
    if (typeof value === 'boolean') muted = value;
  } catch { /* native media fallback */ }
  if (volume === null && video && Number.isFinite(video.volume)) volume = Math.round(video.volume * 100);
  return { volume, muted };
}
