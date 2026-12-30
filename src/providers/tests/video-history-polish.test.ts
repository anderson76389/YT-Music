import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { polishHistoryShelf } from '../history-polish';
import { isBelowQuality, isVisualPlayback, syncTitleBarFullscreen } from '../video-presentation';
import type { MusicPlayer } from '@/types/music-player';

import { formatHistoryDate } from '../history-dates';
import { chooseVideoQuality, normalizeVideoQuality, preferenceForLevel } from '../video-quality';

test('history keeps today and yesterday, converts only known calendar days', () => {
  const now = new Date(2026, 11, 5, 17);
  expect(formatHistoryDate("Aujourd'hui", now)).toBe("Aujourd’hui");
  expect(formatHistoryDate('Yesterday', now)).toBe('Hier');
  expect(formatHistoryDate('Il y a 2 jours', now)).toBe('Jeudi 3 décembre 2026');
  expect(formatHistoryDate('7 days ago', now)).toBe('Samedi 28 novembre 2026');
  expect(formatHistoryDate('1 janvier 2025', now)).toBe('Mercredi 1 janvier 2025');
  expect(formatHistoryDate('label', now, '2026-12-04')).toBe('Hier');
  expect(formatHistoryDate('31 février 2026', now)).toBeUndefined();
  expect(formatHistoryDate('La semaine dernière', now)).toBeUndefined();
  expect(formatHistoryDate('November 2026', now)).toBeUndefined();
  expect(formatHistoryDate('lundi', now)).toBeUndefined();
});

test('native video qualities choose the best available or a lower supported ceiling', () => {
  const levels = ['auto', 'hd720', 'small', 'hd2160', 'hd1080', 'medium'];
  expect(chooseVideoQuality(levels, 'best')).toBe('hd2160');
  expect(chooseVideoQuality(levels, '1440')).toBe('hd1080');
  expect(chooseVideoQuality(levels, '480')).toBe('medium');
  expect(chooseVideoQuality(levels, 'auto')).toBe('auto');
  expect(chooseVideoQuality(['auto'], 'best')).toBeUndefined();
  expect(chooseVideoQuality(['hd720'], '144')).toBe('hd720');
  expect(chooseVideoQuality(['hd4320', 'hd2160'], 'best')).toBe('hd4320');
  expect(normalizeVideoQuality(undefined)).toBe('best');
  expect(preferenceForLevel('hd1080')).toBe('1080');
});

test('only a stream really below the requested quality is corrected', () => {
  expect(isBelowQuality('medium', 'hd1080')).toBe(true);
  expect(isBelowQuality('hd1080', 'hd1080')).toBe(false);
  expect(isBelowQuality('unknown', 'hd1080')).toBe(false);
  expect(isBelowQuality('medium', 'auto')).toBe(false);
  expect(isBelowQuality(undefined, 'hd1080')).toBe(false);
});

test('history formats nested native heading without changing track actions', () => {
  const view = new Window({ url: 'https://music.youtube.com/history' });
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = '<ytmusic-shelf-renderer><div id="header"><yt-formatted-string id="title"><span>Il y a 2 jours</span></yt-formatted-string></div><ytmusic-responsive-list-item-renderer><button>Lire</button></ytmusic-responsive-list-item-renderer></ytmusic-shelf-renderer>';
  const shelf = doc.querySelector('ytmusic-shelf-renderer')!;
  const span = shelf.querySelector('#title span')!;
  const button = shelf.querySelector('button')!;
  polishHistoryShelf(shelf, new Date(2026, 11, 5, 12));
  expect(span.textContent).toBe('Jeudi 3 décembre 2026');
  expect(shelf.querySelector('#title span')).toBe(span);
  expect(shelf.querySelector('button')).toBe(button);
  expect(shelf.hasAttribute('data-ytmd-history-shelf')).toBe(true);
});

test('visible custom video works despite ATV preference; hidden and audio-only clips stay untouched', () => {
  const view = new Window();
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = '<ytmusic-player playback-mode="ATV_PREFERRED"><div id="song-video"><video></video></div></ytmusic-player>';
  const video = doc.querySelector('video')!;
  Object.defineProperty(video, 'videoWidth', { value: 1920 });
  let musicVideoType = 'MUSIC_VIDEO_TYPE_OMV';
  const api = { getPlayerResponse: () => ({ videoDetails: { musicVideoType } }) } as unknown as MusicPlayer;
  doc.body.classList.add('video-toggle-custom-mode');
  expect(isVisualPlayback(doc, api)).toBe(true);
  doc.getElementById('song-video')!.style.display = 'none';
  expect(isVisualPlayback(doc, api)).toBe(false);
  doc.getElementById('song-video')!.style.display = 'block';
  musicVideoType = 'MUSIC_VIDEO_TYPE_ATV';
  expect(isVisualPlayback(doc, api)).toBe(false);
});

test('only the current fullscreen player hides the title bar across navigation', async () => {
  const view = new Window();
  try {
    const doc = view.document as unknown as Document;
    doc.body.innerHTML = '<ytmusic-app><ytmusic-player></ytmusic-player></ytmusic-app>';
    const player = doc.querySelector('ytmusic-player')!;
    const app = player.parentElement!;
    const flag = 'data-ytmd-fullscreen';
    let previous = syncTitleBarFullscreen(null, player);
    expect(app.hasAttribute(flag)).toBe(false);
    player.setAttribute('player-ui-state', 'FULLSCREEN');
    previous = syncTitleBarFullscreen(previous, player);
    expect(app.hasAttribute(flag)).toBe(true);
    player.setAttribute('player-ui-state', 'PLAYER_PAGE_OPEN');
    previous = syncTitleBarFullscreen(previous, player);
    expect(app.hasAttribute(flag)).toBe(false);
    player.setAttribute('player-ui-state', 'FULLSCREEN');
    previous = syncTitleBarFullscreen(previous, player);
    const replacement = app.cloneNode(true) as Element;
    app.replaceWith(replacement);
    previous = syncTitleBarFullscreen(previous, replacement.firstElementChild);
    expect(app.hasAttribute(flag)).toBe(false);
    expect(replacement.hasAttribute(flag)).toBe(true);
    syncTitleBarFullscreen(previous, null);
    expect(replacement.hasAttribute(flag)).toBe(false);
  } finally { await view.happyDOM.close(); }
});
