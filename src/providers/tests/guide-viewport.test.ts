import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { clearGuideViewport, guideViewportHeight, syncGuideViewport, type GuideViewportState } from '../guide-viewport';

const rect = (top: number, bottom: number, width = 300) => ({
  x: 0, y: top, left: 0, right: width, top, bottom,
  width, height: bottom - top, toJSON: () => ({}),
});

test('guide height follows the actual player top, not a constant offset', () => {
  expect(guideViewportHeight(122, 1000)).toBe(878);
  expect(guideViewportHeight(122, 1080)).toBe(958);
  expect(guideViewportHeight(122.5, 1000.3)).toBe(877);
  expect(guideViewportHeight(200, 220)).toBeUndefined();
});

test('fits expanded guide and scroll viewport, then restores compact/fullscreen layout', () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  Object.defineProperty(window, 'innerHeight', { value: 1080, configurable: true });
  doc.body.innerHTML = '<ytmusic-app-layout id="layout" player-visible><ytmusic-guide-renderer id="guide"><div id="guide-wrapper" style="overflow-y:auto"><ytmusic-guide-entry-renderer>Playlist</ytmusic-guide-entry-renderer></div></ytmusic-guide-renderer><ytmusic-player-bar></ytmusic-player-bar></ytmusic-app-layout>';
  const guide = doc.getElementById('guide')!;
  const wrapper = doc.getElementById('guide-wrapper')!;
  const layout = doc.getElementById('layout')!;
  const player = doc.querySelector('ytmusic-player-bar')!;
  let width = 300;
  guide.getBoundingClientRect = () => rect(122, 950, width);
  wrapper.getBoundingClientRect = () => rect(146, 950, width);
  player.getBoundingClientRect = () => rect(1000, 1080, 1920);
  const state: GuideViewportState = { fitted: new Set(), observed: new Set() };
  syncGuideViewport(doc, state);
  expect(guide.style.getPropertyValue('--ytmd-guide-fit-height')).toBe('878px');
  expect(wrapper.style.getPropertyValue('--ytmd-guide-fit-height')).toBe('854px');
  expect(state.observed.has(player)).toBe(true);
  layout.removeAttribute('player-visible');
  syncGuideViewport(doc, state);
  expect(wrapper.style.getPropertyValue('--ytmd-guide-fit-height')).toBe('934px');
  layout.setAttribute('player-visible', '');
  layout.setAttribute('data-ytmd-expanded-video', '');
  syncGuideViewport(doc, state);
  expect(guide.hasAttribute('data-ytmd-guide-fit')).toBe(false);
  layout.removeAttribute('data-ytmd-expanded-video');
  width = 72;
  syncGuideViewport(doc, state);
  expect(wrapper.hasAttribute('data-ytmd-guide-fit')).toBe(false);
  width = 300;
  syncGuideViewport(doc, state);
  clearGuideViewport(state);
  expect(guide.style.getPropertyValue('--ytmd-guide-fit-height')).toBe('');
  expect(wrapper.querySelector('ytmusic-guide-entry-renderer')?.textContent).toBe('Playlist');
});
