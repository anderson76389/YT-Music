import { chooseVideoQuality, normalizeVideoQuality, qualityHeight } from './video-quality';

import type { MusicPlayer } from '@/types/music-player';

/** Don't request video qualities for audio-only tracks or a hidden clip. */
export function isVisualPlayback(doc: Document, api: MusicPlayer): boolean {
  const details = api.getPlayerResponse()?.videoDetails;
  if (!details || details.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV') return false;
  const video = doc.querySelector<HTMLVideoElement>('video');
  if (!video || video.videoWidth === 0) return false;
  const player = doc.querySelector('ytmusic-player');
  const songVideo = doc.querySelector<HTMLElement>('#song-video');
  if (doc.body?.classList.contains('video-toggle-force-hide')) return false;
  // The custom video-toggle plugin may keep ATV_PREFERRED for layout even
  // while a real clip is shown. Trust its actual displayed video container.
  if (songVideo) {
    const style = doc.defaultView?.getComputedStyle(songVideo);
    if (songVideo.hidden || style?.display === 'none' || style?.visibility === 'hidden') return false;
    if (doc.body?.classList.contains('video-toggle-custom-mode')) return true;
  }
  return player?.getAttribute('playback-mode') !== 'ATV_PREFERRED';
}

/** Whether the stream really played is lower than the one requested. */
export function isBelowQuality(current: string | undefined, requested: string): boolean {
  const actual = current ? qualityHeight(current) : undefined;
  const target = qualityHeight(requested);
  return actual !== undefined && target !== undefined && actual < target;
}

// The title bar is a sibling of the app. Reflect only the player state
// already observed below, so adding a track never queries the entire app
// subtree for a fullscreen player.
export function syncTitleBarFullscreen(previous: Element | null, player: Element | null): Element | null {
  const app = player?.closest('ytmusic-app') ?? null;
  if (previous && previous !== app) previous.removeAttribute('data-ytmd-fullscreen');
  app?.toggleAttribute('data-ytmd-fullscreen', player?.getAttribute('player-ui-state') === 'FULLSCREEN');
  return app;
}

/** One event-driven controller, with a bounded retry for newly loaded streams. */
export function setupVideoPresentation(api: MusicPlayer, doc: Document = document): () => void {
  let frame: number | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  let applied: string | undefined;
  let corrections = 0;
  let activeId: string | undefined;
  let preference = normalizeVideoQuality(window.mainConfig.get('options.videoQuality'));
  let layout: HTMLElement | null = null;
  let titleBarApp: Element | null = null;
  let observedPlayer: Element | null = null;
  let observedBar: Element | null = null;
  let observedSongVideo: Element | null = null;
  let observedLayout: Element | null = null;
  const observer = new MutationObserver(() => schedule());

  const clearRetry = () => {
    if (retry !== undefined) clearTimeout(retry);
    retry = undefined;
  };

  const update = () => {
    const nextLayout = doc.querySelector<HTMLElement>('ytmusic-app-layout#layout');
    const player = doc.querySelector('ytmusic-player');
    const bar = doc.querySelector('ytmusic-player-bar');
    const songVideo = doc.querySelector('#song-video');
    if (nextLayout !== observedLayout || player !== observedPlayer || bar !== observedBar || songVideo !== observedSongVideo) {
      observer.disconnect();
      observedLayout = nextLayout;
      observedPlayer = player;
      observedBar = bar;
      observedSongVideo = songVideo;
      if (nextLayout) observer.observe(nextLayout, { attributeFilter: ['player-ui-state', 'player-page-open', 'player-visible'] });
      if (player) observer.observe(player, { attributeFilter: ['playback-mode', 'video-mode', 'player-ui-state'] });
      if (bar) observer.observe(bar, { attributeFilter: ['player-fullscreened'] });
      if (songVideo) observer.observe(songVideo, { attributeFilter: ['style', 'hidden'] });
    }
    titleBarApp = syncTitleBarFullscreen(titleBarApp, player);
    if (layout && layout !== nextLayout) layout.removeAttribute('data-ytmd-expanded-video');
    layout = nextLayout;
    try {
      const videoId = api.getPlayerResponse()?.videoDetails?.videoId;
      if (videoId !== activeId) {
        activeId = videoId;
        applied = undefined;
        retries = 0;
        clearRetry();
      }
      const visual = isVisualPlayback(doc, api);
      const state = layout?.getAttribute('player-ui-state');
      const expanded = !!(layout?.hasAttribute('player-page-open') ||
        state === 'PLAYER_PAGE_OPEN' || state === 'FULLSCREEN' ||
        bar?.hasAttribute('player-fullscreened') || doc.fullscreenElement);
      layout?.toggleAttribute('data-ytmd-expanded-video', visual && expanded);
      if (!visual || !videoId) {
        applied = undefined;
        clearRetry();
        return;
      }

      // Never poll for the entire duration of a song. Only retry at startup
      // when the native player has not yet exposed the available qualities.
      const levels = api.getAvailableQualityLevels?.() ?? [];
      const target = chooseVideoQuality(levels, preference);
      // Auto clears any previously selected range without forcing a resolution.
      const requested = preference === 'auto' ? 'auto' : target;
      if (!requested) {
        if (retry === undefined && retries < 4) {
          retries++;
          retry = setTimeout(() => { retry = undefined; schedule(); }, 650);
        }
        return;
      }
      // Ask again on entering fullscreen: the native player reselects its
      // stream for the new size and may drop the range set beforehand.
      const fullscreen = state === 'FULLSCREEN' || bar?.hasAttribute('player-fullscreened') || !!doc.fullscreenElement;
      const key = videoId + ':' + preference + ':' + requested + ':' + fullscreen;
      if (key !== applied) corrections = 0;
      else if (corrections >= 3 || !isBelowQuality(api.getPlaybackQuality?.(), requested)) return;
      else corrections++;
      // A minimum alone still lets the player settle on another level.
      api.setPlaybackQualityRange(requested, requested);
      api.setPlaybackQuality(requested);
      applied = key;
      clearRetry();
    } catch {
      // The native player can replace its media/API during a navigation.
      // Keep playback untouched and try again on the next native event.
      layout?.removeAttribute('data-ytmd-expanded-video');
    }
  };

  const schedule = () => {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => { frame = undefined; update(); });
  };
  const onMedia = (event: Event) => {
    if (event.target instanceof HTMLVideoElement) schedule();
  };
  const onData = () => schedule();
  const onPreference = () => {
    preference = normalizeVideoQuality(window.mainConfig.get('options.videoQuality'));
    applied = undefined;
    retries = 0;
    clearRetry();
    schedule();
  };
  for (const name of ['loadedmetadata', 'playing', 'resize', 'emptied']) doc.addEventListener(name, onMedia, true);
  doc.addEventListener('fullscreenchange', schedule);
  doc.addEventListener('videodatachange', onData);
  api.addEventListener('onPlaybackQualityChange', schedule);
  window.addEventListener('yt-navigate-finish', schedule);
  window.ipcRenderer.on('ytmd:video-quality-changed', onPreference);
  schedule();
  return () => {
    clearRetry();
    observer.disconnect();
    syncTitleBarFullscreen(titleBarApp, null);
    if (frame !== undefined) cancelAnimationFrame(frame);
    for (const name of ['loadedmetadata', 'playing', 'resize', 'emptied']) doc.removeEventListener(name, onMedia, true);
    doc.removeEventListener('fullscreenchange', schedule);
    doc.removeEventListener('videodatachange', onData);
    api.removeEventListener('onPlaybackQualityChange', schedule);
    window.removeEventListener('yt-navigate-finish', schedule);
    window.ipcRenderer.removeListener('ytmd:video-quality-changed', onPreference);
    layout?.removeAttribute('data-ytmd-expanded-video');
  };
}
