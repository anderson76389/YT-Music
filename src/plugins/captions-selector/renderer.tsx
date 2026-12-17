import { createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';

import { t } from '@/i18n';
import { createRenderer } from '@/utils';

import { CaptionsSettingButton } from './templates/captions-settings-template';

import type { MusicPlayer } from '@/types/music-player';
import type { AppElement } from '@/types/queue';

export interface LanguageOptions {
  displayName: string;
  id: string | null;
  is_default: boolean;
  is_servable: boolean;
  is_translateable: boolean;
  kind: string;
  languageCode: string; // 2 length
  languageName: string;
  name: string | null;
  vss_id: string;
}

export interface CaptionsSelectorConfig {
  enabled: boolean;
  disableCaptions: boolean;
  autoload: boolean;
  lastCaptionsCode: string;
}

const [hidden, setHidden] = createSignal(false);

export default createRenderer<
  {
    captionsSettingsButton?: HTMLElement;
    captionTrackList: LanguageOptions[] | null;
    api: MusicPlayer | null;
    config: CaptionsSelectorConfig | null;
    videoChangeListener: () => void;
    pending?: ReturnType<typeof setTimeout>;
    listener?: () => void;
    source?: HTMLVideoElement;
    disposeButton?: () => void;
  },
  CaptionsSelectorConfig
>({
  captionTrackList: null,
  api: null,
  config: null,
  videoChangeListener() {
    clearTimeout(this.pending);
    const api = this.api;
    if (!api?.loadModule || !api.getOption) {
      setHidden(true);
      return;
    }
    if (this.config?.disableCaptions) {
      this.pending = setTimeout(() => {
        if (this.api === api) api.unloadModule?.('captions');
      }, 100);
      setHidden(true);
      return;
    }
    api.loadModule('captions');
    this.pending = setTimeout(() => {
      if (this.api !== api) return;
      this.captionTrackList = api.getOption('captions', 'tracklist') ?? [];
      if (this.config?.autoload && this.config.lastCaptionsCode) {
        api.setOption?.('captions', 'track', {
          languageCode: this.config.lastCaptionsCode,
        });
      }
      setHidden(!this.captionTrackList?.length);
    }, 250);
  },
  async start({ getConfig }) {
    this.listener = () => this.videoChangeListener();
    this.config = await getConfig();
  },
  stop() {
    clearTimeout(this.pending);
    this.api?.unloadModule?.('captions');
    if (this.listener) this.source?.removeEventListener('peard:src-changed', this.listener);
    this.source = undefined;
    this.disposeButton?.();
    this.disposeButton = undefined;
    this.captionsSettingsButton?.remove();
    this.captionsSettingsButton = undefined;
    this.api = null;
    this.captionTrackList = null;
  },
  onPlayerApiReady(playerApi, { ipc, setConfig }) {
    clearTimeout(this.pending);
    if (this.listener) this.source?.removeEventListener('peard:src-changed', this.listener);
    this.api = playerApi;
    this.disposeButton?.();
    this.disposeButton = undefined;

    const controls = document.querySelector<HTMLElement>('.right-controls-buttons');
    if (!controls || !playerApi.getOption || !playerApi.setOption) {
      console.warn('[YT Music] Sous-titres : commandes du lecteur non montées');
      return;
    }

    this.disposeButton = render(
      () => (
        <Show when={!hidden()}>
          <CaptionsSettingButton
            label={t('plugins.captions-selector.templates.title')}
            onClick={async () => {
              const appApi = document.querySelector<AppElement>('ytmusic-app');

              if (this.captionTrackList?.length) {
                const currentCaptionTrack =
                  playerApi.getOption<LanguageOptions>('captions', 'track');

                let currentIndex = currentCaptionTrack
                  ? this.captionTrackList.indexOf(
                      this.captionTrackList.find(
                        (track) =>
                          track.languageCode ===
                          currentCaptionTrack.languageCode,
                      )!,
                    )
                  : null;

                const captionLabels = [
                  ...this.captionTrackList.map((track) => track.displayName),
                  'None',
                ];

                currentIndex = (await ipc.invoke(
                  'peard:captions-selector',
                  captionLabels,
                  currentIndex,
                )) as number;
                if (currentIndex === null) {
                  return;
                }

                const newCaptions = this.captionTrackList[currentIndex];
                setConfig({ lastCaptionsCode: newCaptions?.languageCode });
                if (newCaptions) {
                  playerApi.setOption('captions', 'track', {
                    languageCode: newCaptions.languageCode,
                  });
                  appApi?.toastService?.show(
                    t('plugins.captions-selector.toast.caption-changed', {
                      language: newCaptions.displayName,
                    }),
                  );
                } else {
                  playerApi.setOption('captions', 'track', {});
                  appApi?.toastService?.show(
                    t('plugins.captions-selector.toast.caption-disabled'),
                  );
                }

                setTimeout(() => playerApi.playVideo());
              } else {
                appApi?.toastService?.show(
                  t('plugins.captions-selector.toast.no-captions'),
                );
              }
            }}
            ref={this.captionsSettingsButton}
          />
        </Show>
      ),
      controls,
    );

    this.source = document.querySelector('video') ?? undefined;
    if (this.listener) this.source?.addEventListener('peard:src-changed', this.listener);
    this.videoChangeListener();
  },
  onConfigChange(newConfig) {
    this.config = newConfig;
    // Apply disable/autoload immediately, not only after changing songs.
    if (this.api) this.videoChangeListener();
  },
});
