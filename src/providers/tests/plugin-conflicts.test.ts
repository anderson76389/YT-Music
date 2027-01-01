import { expect, test } from '@playwright/test';

import { escapeXml } from '@/plugins/notifications/xml';

import { setAudioEffect, type AudioSession } from '../audio-session';
import { resolveRequest } from '../request-blockers';

function node(name: string) {
  const outputs = new Set<string>();
  const self = {
    name,
    outputs,
    connect(to: { name: string }) { outputs.add(to.name); },
    disconnect(to: { name: string }) {
      if (!outputs.delete(to.name)) throw new Error('not connected');
    },
  };
  return self;
}

test('equalizer and compressor are chained in either order, never played in parallel', () => {
  for (const order of [['equalizer', 'compressor'], ['compressor', 'equalizer']] as const) {
    const source = node('source');
    const nodes = { equalizer: node('equalizer'), compressor: node('compressor') };
    const session = {
      audioSource: source, audioContext: { destination: node('speakers') },
    } as unknown as AudioSession;
    // The renderer's direct path, and an analyser owned by another plugin.
    source.connect(node('speakers'));
    source.connect(node('analyser'));
    const set = (id: 'equalizer' | 'compressor', on: boolean) => {
      const effect = nodes[id] as unknown as AudioNode;
      setAudioEffect(session, id, on ? { input: effect, output: effect } : null);
    };
    for (const id of order) set(id, true);
    expect([...source.outputs].sort()).toEqual(['analyser', 'equalizer']);
    expect([...nodes.equalizer.outputs]).toEqual(['compressor']);
    expect([...nodes.compressor.outputs]).toEqual(['speakers']);
    set('equalizer', false);
    expect([...source.outputs].sort()).toEqual(['analyser', 'compressor']);
    expect(nodes.equalizer.outputs.size).toBe(0);
    set('compressor', false);
    expect([...source.outputs].sort()).toEqual(['analyser', 'speakers']);
  }
});

test('every active request blocker is consulted until one of them acts', async () => {
  const calls: string[] = [];
  const blocker = (name: string, result: object) => ({
    onBeforeRequest(_: unknown, callback: (value: object) => void) { calls.push(name); callback(result); },
  });
  expect(await resolveRequest([blocker('ads', {}), blocker('trackers', { cancel: true })], {}))
    .toEqual({ cancel: true });
  expect(calls).toEqual(['ads', 'trackers']);
  expect(await resolveRequest([blocker('ads', { cancel: true }), blocker('unused', {})], {}))
    .toEqual({ cancel: true });
  expect(calls).not.toContain('unused');
  expect(await resolveRequest([], {})).toEqual({});
});

test('a title with special characters keeps the Windows notification valid', () => {
  expect(escapeXml('Simon & Garfunkel <"Live">')).toBe('Simon &amp; Garfunkel &lt;&quot;Live&quot;&gt;');
});
