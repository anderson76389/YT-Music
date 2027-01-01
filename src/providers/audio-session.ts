/** Unique WebAudio session created by the YouTube Music renderer.
 * Exposes it to audio plugins activated after playback has already started.
 * It is local to one renderer document and is recreated on full reload.
 */
export type AudioSession = {
  audioContext: AudioContext;
  audioSource: MediaElementAudioSourceNode;
};

let current: AudioSession | null = null;

export function rememberAudioSession(session: AudioSession): void {
  current = session;
}

export function getAudioSession(): AudioSession | null {
  return current;
}

type AudioEffect = { input: AudioNode; output: AudioNode };
type AudioEffectId = 'equalizer' | 'compressor';
type AudioGraph = {
  effects: Partial<Record<AudioEffectId, AudioEffect>>;
  links: [AudioNode, AudioNode][];
};

const EFFECT_ORDER: readonly AudioEffectId[] = ['equalizer', 'compressor'];
const graphs = new WeakMap<AudioNode, AudioGraph>();

/**
 * Insert or remove an effect between the player and the speakers. Effects are
 * chained: each plugin wiring its own path would play the sound twice.
 */
export function setAudioEffect(
  { audioSource, audioContext }: AudioSession,
  id: AudioEffectId,
  effect: AudioEffect | null,
): void {
  const { destination } = audioContext;
  const graph = graphs.get(audioSource) ?? { effects: {}, links: [[audioSource, destination]] };
  graphs.set(audioSource, graph);
  if (effect) graph.effects[id] = effect;
  else delete graph.effects[id];

  for (const [from, to] of graph.links) {
    try { from.disconnect(to); } catch { /* already detached */ }
  }
  graph.links = [];
  let from: AudioNode = audioSource;
  for (const name of EFFECT_ORDER) {
    const next = graph.effects[name];
    if (!next) continue;
    from.connect(next.input);
    graph.links.push([from, next.input]);
    from = next.output;
  }
  from.connect(destination);
  graph.links.push([from, destination]);
}
