import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { navigateTrack, setTransportVolume } from '../transport-controls';
import { latestValueThrottle } from '../latest-value-throttle';

function fixture(html: string): Document {
  const win = new Window();
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = html;
  return doc;
}

test('skips stale controls, supports native alternate markup and does not double skip', () => {
  const doc = fixture('<ytmusic-player-bar hidden><button class="next-button"></button></ytmusic-player-bar><ytmusic-player-bar><button id="next-button">Next</button><button aria-label="Précédent">Previous</button></ytmusic-player-bar><div id="movie_player"></div>');
  const actions: string[] = [];
  doc.querySelector('.next-button')!.addEventListener('click', () => actions.push('stale'));
  doc.querySelector('#next-button')!.addEventListener('click', () => actions.push('next'));
  doc.querySelector('[aria-label="Précédent"]')!.addEventListener('click', () => actions.push('previous'));
  Object.assign(doc.querySelector('#movie_player')!, { nextVideo: () => actions.push('api') });
  expect(navigateTrack(doc, 'next')).toBe(true);
  expect(navigateTrack(doc, 'previous')).toBe(true);
  expect(actions).toEqual(['next', 'previous']);
});

test('native player API fallback resolves the replacement and respects disabled controls', () => {
  const doc = fixture('<ytmusic-player-bar></ytmusic-player-bar><div id="movie_player"></div>');
  let count = 0;
  Object.assign(doc.querySelector('#movie_player')!, { nextVideo: () => { count++; } });
  expect(navigateTrack(doc, 'next')).toBe(true);
  doc.querySelector('#movie_player')!.remove();
  const player = doc.createElement('div');
  player.id = 'movie_player';
  Object.assign(player, { previousVideo: () => { count += 10; } });
  doc.body.append(player);
  expect(navigateTrack(doc, 'previous')).toBe(true);
  doc.querySelector('ytmusic-player-bar')!.innerHTML = '<button class="previous-button" disabled></button>';
  expect(navigateTrack(doc, 'previous')).toBe(false);
  expect(count).toBe(11);
});

test('the native bar hidden by a fullscreen video still drives the queue', () => {
  const doc = fixture('<ytmusic-player-bar style="display: none"><button class="next-button"></button></ytmusic-player-bar><div id="movie_player"></div>');
  const actions: string[] = [];
  doc.querySelector('.next-button')!.addEventListener('click', () => actions.push('native'));
  Object.assign(doc.querySelector('#movie_player')!, { nextVideo: () => actions.push('api') });
  navigateTrack(doc, 'next');
  doc.documentElement.setAttribute('data-ytmd-video-fullscreen', '');
  navigateTrack(doc, 'next');
  expect(actions).toEqual(['api', 'native']);
});

test('volume remains usable even if the native player API is temporarily unavailable', () => {
  const doc = fixture('<video></video><div id="movie_player"></div>');
  const player = doc.querySelector('#movie_player')!;
  Object.assign(player, { setVolume: () => { throw Error('replaced API'); } });
  setTransportVolume(doc, 37);
  const video = doc.querySelector('video')!;
  expect(video.volume).toBeCloseTo(0.37);
  expect(video.muted).toBe(false);
  setTransportVolume(doc, 120);
  expect(video.volume).toBe(1);
  setTransportVolume(doc, -1);
  expect(video.volume).toBe(0);
});

test('progress bursts send at most one leading and one trailing latest value', async () => {
  const values: number[] = [];
  const throttle = latestValueThrottle((value) => values.push(value), 25);
  throttle.push(0);
  for (let i=1;i<=200;i++) throttle.push(i);
  expect(values).toEqual([0]);
  await new Promise(resolve => setTimeout(resolve, 60));
  expect(values).toEqual([0,200]);
  throttle.push(42, true);
  expect(values).toEqual([0,200,42]);
  throttle.cancel();
});
