import { t } from '@/i18n';
import { type AudioSession, getAudioSession, setAudioEffect } from '@/providers/audio-session';
import { createPlugin } from '@/utils';

const createCompressorNode = (
  audioContext: AudioContext,
): DynamicsCompressorNode => {
  const compressor = audioContext.createDynamicsCompressor();

  compressor.threshold.value = -50;
  compressor.ratio.value = 12;
  compressor.knee.value = 40;
  compressor.attack.value = 0;
  compressor.release.value = 0.25;

  return compressor;
};

let connected: AudioSession | null = null;

const audioCanPlayHandler = ({ detail }: CustomEvent<Compressor>) => {
  // The same source is kept from one song to the next.
  if (connected?.audioSource === detail.audioSource) return;
  const compressor = createCompressorNode(detail.audioContext);
  setAudioEffect(detail, 'compressor', { input: compressor, output: compressor });
  connected = detail;
};

export default createPlugin({
  name: () => t('plugins.audio-compressor.name'),
  description: () => t('plugins.audio-compressor.description'),

  renderer: {
    start() {
      document.addEventListener('peard:audio-can-play', audioCanPlayHandler, {
        passive: true,
      });
      const session = getAudioSession();
      if (session) {
        audioCanPlayHandler(new CustomEvent('peard:audio-can-play', { detail: session }));
      }
    },

    stop() {
      document.removeEventListener('peard:audio-can-play', audioCanPlayHandler);
      if (connected) setAudioEffect(connected, 'compressor', null);
      connected = null;
    },
  },
});
