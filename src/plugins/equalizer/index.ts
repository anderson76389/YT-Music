import { t } from '@/i18n';
import { createPlugin } from '@/utils';
import { type AudioSession, getAudioSession, setAudioEffect } from '@/providers/audio-session';

import {
  defaultPresets,
  presetConfigs,
  type Preset,
  type FilterConfig,
} from './presets';

import type { MenuTemplate } from '@/menu';
import type { MenuContext } from '@/types/contexts';

export type EqualizerPluginConfig = {
  enabled: boolean;
  filters: FilterConfig[];
  presets: { [preset in Preset]: boolean };
};

/** Une seule chaîne de filtres, remplacée lors d'un changement de preset. */
function applyEqualizer(session: AudioSession, config: EqualizerPluginConfig): void {
  const specs = [
    ...(config.filters ?? []),
    ...defaultPresets
      .filter((preset) => config.presets?.[preset])
      .map((preset) => presetConfigs[preset]),
  ];
  const nodes = specs.map((filter) => {
    const node = session.audioContext.createBiquadFilter();
    node.type = filter.type;
    node.frequency.value = filter.frequency;
    node.Q.value = filter.Q;
    node.gain.value = filter.gain;
    return node;
  });
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  setAudioEffect(session, 'equalizer', nodes.length
    ? { input: nodes[0], output: nodes[nodes.length - 1] }
    : null);
}

export default createPlugin({
  name: () => t('plugins.equalizer.name'),
  description: () => t('plugins.equalizer.description'),
  restartNeeded: false,
  addedVersion: '3.7.X',
  config: {
    enabled: false,
    filters: [],
    presets: { 'bass-booster': false },
  } as EqualizerPluginConfig,
  menu: async ({
    getConfig,
    setConfig,
  }: MenuContext<EqualizerPluginConfig>): Promise<MenuTemplate> => {
    const config = await getConfig();

    return [
      {
        label: t('plugins.equalizer.menu.presets.label'),
        type: 'submenu',
        submenu: defaultPresets.map((preset) => ({
          label: t(`plugins.equalizer.menu.presets.list.${preset}`),
          type: 'radio',
          checked: config.presets[preset],
          click() {
            setConfig({
              presets: { ...config.presets, [preset]: !config.presets[preset] },
            });
          },
        })),
      },
    ];
  },
  renderer: {
    settings: null as EqualizerPluginConfig | null,
    session: null as AudioSession | null,
    onAudioReady: null as EventListener | null,
    async start({ getConfig }) {
      this.settings = await getConfig();
      if (this.onAudioReady) document.removeEventListener('peard:audio-can-play', this.onAudioReady);
      this.onAudioReady = ((event: Event) => {
        const { detail } = event as CustomEvent<AudioSession>;
        if (!detail?.audioSource || !detail.audioContext) return;
        // The same source is kept from one song to the next.
        if (this.session?.audioSource === detail.audioSource) return;
        this.session = detail;
        applyEqualizer(detail, this.settings!);
      }) as EventListener;
      document.addEventListener('peard:audio-can-play', this.onAudioReady);
      // Activation en cours de lecture : connecter immédiatement les filtres
      // à l'AudioContext déjà créé par le lecteur.
      const session = getAudioSession();
      if (session) {
        this.onAudioReady(new CustomEvent('peard:audio-can-play', { detail: session }));
      }
    },
    onConfigChange(config: EqualizerPluginConfig) {
      this.settings = config;
      if (this.session) applyEqualizer(this.session, config);
    },
    stop() {
      if (this.onAudioReady) document.removeEventListener('peard:audio-can-play', this.onAudioReady);
      this.onAudioReady = null;
      if (this.session) setAudioEffect(this.session, 'equalizer', null);
      this.session = null;
      this.settings = null;
    },
  },
});
