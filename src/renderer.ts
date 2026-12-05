import i18next from 'i18next';
import { setTheme } from 'mdui/functions/setTheme.js';
import 'mdui/mdui.css';
import 'mdui';

import { loadI18n, setLanguage, t as i18t } from '@/i18n';
import {
  defaultTrustedTypePolicy,
  registerWindowDefaultTrustedTypePolicy,
} from '@/utils/trusted-types';

import {
  createContext,
  forceLoadRendererPlugin,
  forceUnloadRendererPlugin,
  getAllLoadedRendererPlugins,
  loadAllRendererPlugins,
  setRendererPlayerApi,
} from './loader/renderer';
import { startingPages } from './providers/extracted-data';
import { setupSongInfo } from './providers/song-info-front';
import { setupSidebarPolish } from './providers/sidebar-polish';
import { setupToastDismiss } from './providers/toast-dismiss';
import { setupHistoryPolish } from './providers/history-polish';
import { setupVideoPresentation } from './providers/video-presentation';
import { applyAppearanceOptions } from './providers/settings-appearance';
import { rememberAudioSession } from './providers/audio-session';
import { getThumbnailPlayingState } from './providers/windows-thumbnail-state';
import { currentTransportApi, navigateTrack, readTransportVolume, setTransportVolume } from './providers/transport-controls';

import type { MusicPlayer } from '@/types/music-player';
import type { MusicPlayerAppElement } from '@/types/music-player-app-element';
import type { QueueResponse } from '@/types/music-player-desktop-internal';
import type { PluginConfig } from '@/types/plugins';
import type { QueueElement } from '@/types/queue';
import type { SearchBoxElement } from '@/types/search-box-element';

setTheme('dark');

let api: (Element & MusicPlayer) | null = null;
let isPluginLoaded = false;
let isApiLoaded = false;
let firstDataLoaded = false;

registerWindowDefaultTrustedTypePolicy();

async function listenForApiLoad() {
  if (!isApiLoaded) {
    api = document.querySelector('#movie_player');
    if (api && document.querySelector('video')) {
      isApiLoaded = true;
      await onApiLoaded();

      return;
    }
  }
}

async function onApiLoaded() {
  // Workaround for macOS traffic lights
  {
    let osType = 'Unknown';
    if (window.electronIs.osx()) {
      osType = 'Macintosh';
    } else if (window.electronIs.windows()) {
      osType = 'Windows';
    } else if (window.electronIs.linux()) {
      osType = 'Linux';
    }
    document.documentElement.setAttribute('data-os', osType);
  }

  setupVideoPresentation(api!);

  // Workaround for #2459
  document
    .querySelector('button.video-button.ytmusic-av-toggle')
    ?.addEventListener('click', () =>
      window.dispatchEvent(new Event('resize')),
    );

  window.ipcRenderer.on('peard:seek-to', (_, t: number) => api!.seekTo(t));
  window.ipcRenderer.on('peard:seek-by', (_, t: number) => api!.seekBy(t));
  window.ipcRenderer.on('peard:shuffle', () => {
    document
      .querySelector<HTMLElement & { queue: { shuffle: () => void } }>(
        'ytmusic-player-bar',
      )
      ?.queue.shuffle();
  });

  const isShuffled = () => {
    const isShuffled =
      document
        .querySelector<HTMLElement>('ytmusic-player-bar')
        ?.attributes.getNamedItem('shuffle-on') ?? null;

    return isShuffled !== null;
  };

  window.ipcRenderer.on('peard:get-shuffle', () => {
    window.ipcRenderer.send('peard:get-shuffle-response', isShuffled());
  });

  window.ipcRenderer.on(
    'peard:update-like',
    (_, status: 'LIKE' | 'DISLIKE' = 'LIKE') => {
      document
        .querySelector<
          HTMLElement & { updateLikeStatus: (status: string) => void }
        >('#like-button-renderer')
        ?.updateLikeStatus(status);
    },
  );
  window.ipcRenderer.on('peard:switch-repeat', (_, repeat = 1) => {
    for (let i = 0; i < repeat; i++) {
      document
        .querySelector<HTMLElement & { onRepeatButtonClick: () => void }>(
          'ytmusic-player-bar',
        )
        ?.onRepeatButtonClick();
    }
  });

  const isFullscreen = () => {
    const isFullscreen =
      document
        .querySelector<HTMLElement>('ytmusic-player-bar')
        ?.attributes.getNamedItem('player-fullscreened') ?? null;

    return isFullscreen !== null;
  };

  const clickFullscreenButton = (isFullscreenValue: boolean) => {
    const fullscreen = isFullscreen();
    if (isFullscreenValue === fullscreen) {
      return;
    }

    if (fullscreen) {
      document.querySelector<HTMLElement>('.exit-fullscreen-button')?.click();
    } else {
      document.querySelector<HTMLElement>('.fullscreen-button')?.click();
    }
  };

  window.ipcRenderer.on('peard:get-fullscreen', () => {
    window.ipcRenderer.send('peard:set-fullscreen', isFullscreen());
  });

  window.ipcRenderer.on(
    'peard:click-fullscreen-button',
    (_, fullscreen: boolean | undefined) => {
      clickFullscreenButton(fullscreen ?? false);
    },
  );

  window.ipcRenderer.on('peard:toggle-mute', (_) => {
    document
      .querySelector<HTMLElement & { onVolumeClick: () => void }>(
        'ytmusic-player-bar',
      )
      ?.onVolumeClick();
  });

  window.ipcRenderer.on('peard:get-queue', () => {
    const queue = document.querySelector<QueueElement>('#queue');
    window.ipcRenderer.send('peard:get-queue-response', {
      items: queue?.queue.getItems(),
      autoPlaying: queue?.queue.autoPlaying,
      continuation: queue?.queue.continuation,
    } satisfies QueueResponse);
  });

  window.ipcRenderer.on(
    'peard:add-to-queue',
    (_, videoId: string, queueInsertPosition: string) => {
      const queue = document.querySelector<QueueElement>('#queue');
      const app = document.querySelector<MusicPlayerAppElement>('ytmusic-app');
      if (!app) return;

      const store = queue?.queue.store.store;
      if (!store) return;

      app.networkManager
        .fetch('/music/get_queue', {
          queueContextParams: store.getState().queue.queueContextParams,
          queueInsertPosition,
          videoIds: [videoId],
        })
        .then((result) => {
          if (
            result &&
            typeof result === 'object' &&
            'queueDatas' in result &&
            Array.isArray(result.queueDatas)
          ) {
            const queueItems = store.getState().queue.items;
            const queueItemsLength = queueItems.length ?? 0;
            queue?.dispatch({
              type: 'ADD_ITEMS',
              payload: {
                nextQueueItemId: store.getState().queue.nextQueueItemId,
                index:
                  queueInsertPosition === 'INSERT_AFTER_CURRENT_VIDEO'
                    ? queueItems.findIndex(
                        (it) =>
                          (
                            it.playlistPanelVideoRenderer ||
                            it.playlistPanelVideoWrapperRenderer
                              ?.primaryRenderer.playlistPanelVideoRenderer
                          )?.selected,
                      ) + 1 || queueItemsLength
                    : queueItemsLength,
                items: result.queueDatas
                  .map((it) =>
                    typeof it === 'object' && it && 'content' in it
                      ? it.content
                      : null,
                  )
                  .filter(Boolean),
                shuffleEnabled: false,
                shouldAssignIds: true,
              },
            });
          }
        });
    },
  );
  window.ipcRenderer.on(
    'peard:move-in-queue',
    (_, fromIndex: number, toIndex: number) => {
      const queue = document.querySelector<QueueElement>('#queue');
      queue?.dispatch({
        type: 'MOVE_ITEM',
        payload: {
          fromIndex,
          toIndex,
        },
      });
    },
  );
  window.ipcRenderer.on('peard:remove-from-queue', (_, index: number) => {
    const queue = document.querySelector<QueueElement>('#queue');
    queue?.dispatch({
      type: 'REMOVE_ITEM',
      payload: index,
    });
  });
  window.ipcRenderer.on('peard:set-queue-index', (_, index: number) => {
    const queue = document.querySelector<QueueElement>('#queue');
    queue?.dispatch({
      type: 'SET_INDEX',
      payload: index,
    });
  });
  window.ipcRenderer.on('peard:clear-queue', () => {
    const queue = document.querySelector<QueueElement>('#queue');
    queue?.queue.store.store.dispatch({
      type: 'SET_PLAYER_PAGE_INFO',
      payload: { open: false },
    });
    queue?.dispatch({
      type: 'CLEAR',
    });
  });

  window.ipcRenderer.on(
    'peard:search',
    async (_, query: string, params?: string, continuation?: string) => {
      const app = document.querySelector<MusicPlayerAppElement>('ytmusic-app');
      const searchBox =
        document.querySelector<SearchBoxElement>('ytmusic-search-box');

      if (!app || !searchBox) return;

      const result = await app.networkManager.fetch<
        unknown,
        {
          query: string;
          params?: string;
          continuation?: string;
          suggestStats?: unknown;
        }
      >('/search', {
        query,
        params,
        continuation,
        suggestStats: searchBox.getSearchboxStats(),
      });

      window.ipcRenderer.send('peard:search-results', result);
    },
  );

  const video = document.querySelector('video')!;
  let previousMiniState: string | undefined;
  const reportMiniState = (force = false) => {
    if (!api) return;
    try {
      const playing = getThumbnailPlayingState(api.getPlayerState(), video.paused, video.ended);
      const { volume, muted } = readTransportVolume(document);
      const state = `${playing}:${volume}:${muted}`;
      if (!force && previousMiniState === state) return;
      previousMiniState = state;
      window.ipcRenderer.send('ytmd:mini-player-state', playing, volume, muted);
    } catch {
      // The native player may be replacing its media.
    }
  };
  window.ipcRenderer.on('ytmd:mini-request-state', () => reportMiniState(true));
  const onMiniMediaEvent = () => reportMiniState();
  for (const name of ['playing', 'pause', 'ended', 'volumechange', 'loadedmetadata']) {
    document.addEventListener(name, onMiniMediaEvent, { capture: true, passive: true });
  }
  api?.addEventListener('onStateChange', onMiniMediaEvent);
  reportMiniState();

  // L'aperçu de Windows a besoin de l'état réel du lecteur, y compris avant
  // le premier chargement des métadonnées. Simple observation du média :
  // aucune modification de playVideo/pauseVideo ni des plugins.
  if (window.electronIs.windows()) {
    let previousPlaying: boolean | undefined;
    const reportThumbnailPlayback = (force = false) => {
      // Le <video> peut rester en pause alors que la musique est lue via
      // le lecteur YouTube. Utiliser en priorité son état (1 = lecture,
      // 2 = pause) pour éviter une icône de miniature bloquée sur ▶.
      let playerState: number | undefined;
      try {
        playerState = api?.getPlayerState();
      } catch {
        playerState = undefined;
      }
      const playing = getThumbnailPlayingState(playerState, video.paused, video.ended);
      if (!force && previousPlaying === playing) return;
      previousPlaying = playing;
      window.ipcRenderer.send('ytmd:taskbar-playback-state', playing);
    };
    const onThumbnailMediaEvent = () => reportThumbnailPlayback();
    for (const eventName of ['play', 'playing', 'pause', 'ended', 'loadedmetadata', 'emptied']) {
      document.addEventListener(eventName, onThumbnailMediaEvent, { capture: true, passive: true });
    }
    // Le changement d'état du lecteur couvre les pistes audio et les
    // remplacements du média HTML, sans polling en arrière-plan.
    api?.addEventListener('onStateChange', onThumbnailMediaEvent);
    window.ipcRenderer.on('ytmd:request-playback-state', () => reportThumbnailPlayback(true));
    reportThumbnailPlayback();
  }

  const audioContext = new AudioContext();
  const audioSource = audioContext.createMediaElementSource(video);
  audioSource.connect(audioContext.destination);
  // Plugins audio activés après le démarrage ont besoin de la source
  // courante; l'événement peard:audio-can-play n'est pas rejoué seul.
  rememberAudioSession({ audioContext, audioSource });

  for (const [id, plugin] of Object.entries(getAllLoadedRendererPlugins())) {
    if (typeof plugin.renderer !== 'function') {
      await plugin.renderer?.onPlayerApiReady?.call(
        plugin.renderer,
        api!,
        createContext(id),
      );
    }
  }
  setRendererPlayerApi(api!);

  if (firstDataLoaded) {
    document.dispatchEvent(
      new CustomEvent('videodatachange', { detail: { name: 'dataloaded' } }),
    );
  }

  const audioCanPlayEventDispatcher = () => {
    document.dispatchEvent(
      new CustomEvent('peard:audio-can-play', {
        detail: {
          audioContext,
          audioSource,
        },
      }),
    );
  };

  const loadstartListener = () => {
    // Emit "audioCanPlay" for each video
    video.addEventListener('canplaythrough', audioCanPlayEventDispatcher, {
      once: true,
    });
  };

  if (video.readyState === 4 /* HAVE_ENOUGH_DATA (loaded) */) {
    audioCanPlayEventDispatcher();
  }

  video.addEventListener('loadstart', loadstartListener, { passive: true });

  window.ipcRenderer.send('peard:player-api-loaded');

  // Navigate to "Starting page"
  const startingPage: string = window.mainConfig.get('options.startingPage');
  if (startingPage && startingPages[startingPage]) {
    document
      .querySelector<MusicPlayerAppElement>('ytmusic-app')
      ?.navigate(startingPages[startingPage]);
  }

  // Mêmes réglages visuels que Pear Desktop, appliqués aussi lorsqu'ils
  // changent dans Paramètres pendant la lecture.
  updateSettingsAppearance();

}

const definePearTransElements = () => {
  customElements.define(
    'pear-trans',
    class extends HTMLElement {
      connectedCallback() {
        const key = this.getAttribute('key');
        if (key) {
          const targetHtml = i18t(key);
          (this.innerHTML as string | TrustedHTML) = defaultTrustedTypePolicy
            ? defaultTrustedTypePolicy.createHTML(targetHtml)
            : targetHtml;
        }
      }
    },
  );
};

const preload = async () => {
  await loadI18n();
  await setLanguage(window.mainConfig.get('options.language') ?? 'en');
  window.i18n = {
    t: i18t.bind(i18next),
  };
  definePearTransElements();
  if (document.body?.dataset?.os) {
    document.body.dataset.os = navigator.userAgent;
  }
};

const updateSettingsAppearance = () => {
  applyAppearanceOptions(document, {
    removeUpgradeButton: window.mainConfig.get('options.removeUpgradeButton'),
    likeButtons: window.mainConfig.get('options.likeButtons'),
    swapLikeButtonsOrder: window.mainConfig.get('options.swapLikeButtonsOrder'),
  });
};

// Register transport IPC before loading optional plugins. Resolve the current
// native player when a command arrives, instead of retaining a stale DOM node.
const setupTransport = () => {
  window.ipcRenderer.on('peard:previous-video', () => { navigateTrack(document, 'previous'); });
  window.ipcRenderer.on('peard:next-video', () => { navigateTrack(document, 'next'); });
  window.ipcRenderer.on('peard:play', () => currentTransportApi(document)?.playVideo?.());
  window.ipcRenderer.on('peard:pause', () => currentTransportApi(document)?.pauseVideo?.());
  window.ipcRenderer.on('peard:toggle-play', () => {
    const player = currentTransportApi(document);
    const media = document.querySelector('video');
    if (!player) return;
    let state: number | undefined;
    try { state = player.getPlayerState?.(); } catch { /* use native media */ }
    if (getThumbnailPlayingState(state, media?.paused ?? true, media?.ended ?? false)) player.pauseVideo?.();
    else player.playVideo?.();
  });
  window.ipcRenderer.on('peard:update-volume', (_, volume: number) => setTransportVolume(document, volume));
};

const main = async () => {
  setupTransport();
  // Navigation is independent from playback and plugin initialization.
  setupSidebarPolish();
  setupHistoryPolish();
  setupToastDismiss();
  window.ipcRenderer.on('ytmd:appearance-settings-changed', updateSettingsAppearance);
  updateSettingsAppearance();

  // Subscribe before awaiting any slow plugin. Otherwise commands emitted
  // while an extension initializes are lost, leaving it apparently enabled
  // in the menu but missing in the renderer.
  window.ipcRenderer.on('plugin:unload', async (_event, id: string) => {
    await forceUnloadRendererPlugin(id);
  });
  window.ipcRenderer.on('plugin:enable', async (_event, id: string) => {
    // Le chargeur appelle onPlayerApiReady une seule fois si l'API est prête.
    // Ne pas l'appeler une seconde fois ici (écouteurs/timers dupliqués).
    await forceLoadRendererPlugin(id);
  });

  window.ipcRenderer.on(
    'config-changed',
    (_event, id: string, newConfig: PluginConfig) => {
      const plugin = getAllLoadedRendererPlugins()[id];
      if (plugin && typeof plugin.renderer !== 'function') {
        plugin.renderer?.onConfigChange?.call(plugin.renderer, newConfig);
      }
    },
  );

  await loadAllRendererPlugins();
  isPluginLoaded = true;

  // Wait for complete load of the api
  await listenForApiLoad();

  // Blocks the "Are You Still There?" popup by setting the last active time to Date.now every 15min
  setInterval(() => (window._lact = Date.now()), 900_000);

  // Setup back to front logger
  if (window.electronIs.dev()) {
    window.ipcRenderer.on('log', (_event, log: string) => {
      console.log(JSON.parse(log));
    });
  }
};

const initObserver = async () => {
  // check document.documentElement is ready
  await new Promise<void>((resolve) => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => resolve(), {
        once: true,
      });
    } else {
      resolve();
    }
  });

  const inspectPlayer = () => {
    const playerApi = document.querySelector<Element & MusicPlayer>(
      '#movie_player',
    );
    if (playerApi && document.querySelector('video')) {
      observer.disconnect();

      // Inject song-info provider
      setupSongInfo(playerApi);
      const dataLoadedListener = (name: string) => {
        if (!firstDataLoaded && name === 'dataloaded') {
          firstDataLoaded = true;
          playerApi.removeEventListener('videodatachange', dataLoadedListener);
        }
      };
      playerApi.addEventListener('videodatachange', dataLoadedListener);

      if (isPluginLoaded && !isApiLoaded) {
        void listenForApiLoad();
      }
    }
  };

  const observer = new MutationObserver(inspectPlayer);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  inspectPlayer();
};

initObserver().then(preload).then(main);
