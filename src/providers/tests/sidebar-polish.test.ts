import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { filterAccountMenu } from '../account-menu';
import {
  HISTORY_BROWSE_ID,
  isHistoryPath,
  isNativeLyricsTabLabel,
  polishSidebar,
  isSubscribeGuideItem,
  normalizeSidebarLabel,
  preferredSidebarLabel,
} from '../sidebar-polish';

test('retire exclusivement S’abonner de la navigation principale', () => {
  expect(isSubscribeGuideItem("S'abonner")).toBe(true);
  expect(isSubscribeGuideItem('  S’abonner  ')).toBe(true);
  expect(isSubscribeGuideItem('Bibliothèque')).toBe(false);
  expect(isSubscribeGuideItem('Abonnements')).toBe(false);
  expect(isSubscribeGuideItem('S’abonner à une chaîne')).toBe(false);
});

test('choisit un seul onglet courant selon la route', () => {
  expect(preferredSidebarLabel('/')).toBe('accueil');
  expect(preferredSidebarLabel('/library')).toBe('bibliothèque');
  expect(preferredSidebarLabel('/explore')).toBe('explorer');
  expect(preferredSidebarLabel('/watch?v=123')).toBeNull();
  expect(normalizeSidebarLabel('  BIbliothèque  ')).toBe('bibliothèque');
});

test('masque uniquement le libellé de l’onglet natif des paroles', () => {
  expect(isNativeLyricsTabLabel('PAROLES')).toBe(true);
  expect(isNativeLyricsTabLabel('Lyrics')).toBe(true);
  expect(isNativeLyricsTabLabel('Commentaires')).toBe(false);
  expect(isNativeLyricsTabLabel('À suivre')).toBe(false);
  expect(isNativeLyricsTabLabel('My Lyrics Playlist')).toBe(false);
});

test('reconnaît les deux routes natives de l’historique', () => {
  expect(preferredSidebarLabel('/history')).toBe('historique');
  expect(preferredSidebarLabel('/browse/FEmusic_history')).toBe('historique');
  expect(isHistoryPath('/history/')).toBe(true);
  expect(isHistoryPath('/library/history')).toBe(false);
});

test('insère une seule entrée juste après Bibliothèque et navigue dans le compte natif', () => {
  const window = new Window({ url: 'https://music.youtube.com/' });
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<ytmusic-app></ytmusic-app><div id="guide"><ytmusic-guide-entry-renderer selected><span id="title">Accueil</span></ytmusic-guide-entry-renderer><ytmusic-guide-entry-renderer><a href="/library">Bibliothèque</a></ytmusic-guide-entry-renderer><ytmusic-guide-entry-renderer><span>Playlist</span></ytmusic-guide-entry-renderer></div>';
  const app = doc.querySelector('ytmusic-app') as HTMLElement & { navigate: (page: string) => void };
  const visited: string[] = [];
  app.navigate = (page) => { visited.push(page); };
  polishSidebar(doc, '/');
  polishSidebar(doc, '/history');
  const links = doc.querySelectorAll<HTMLAnchorElement>('[data-ytmd-history-link]');
  expect(links.length).toBe(1);
  const link = links[0];
  expect(link.querySelector('svg')?.getAttribute('width')).toBe('24');
  expect(link.querySelector('svg')?.getAttribute('height')).toBe('24');
  expect(link.previousElementSibling?.textContent).toBe('Bibliothèque');
  expect(link.getAttribute('href')).toBe('/history');
  expect(link.getAttribute('aria-current')).toBe('page');
  expect(doc.querySelectorAll('[data-ytmd-active-nav]').length).toBe(0);
  link.click();
  expect(visited).toEqual([HISTORY_BROWSE_ID]);
  polishSidebar(doc, '/library');
  expect(link.hasAttribute('aria-current')).toBe(false);
  expect(doc.querySelector('[data-ytmd-active-nav]')?.textContent).toBe('Bibliothèque');
});

test('ne duplique pas une entrée native et répare un guide reconstruit', () => {
  const window = new Window({ url: 'https://music.youtube.com/' });
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<div id="guide"><ytmusic-guide-entry-renderer><a href="/library">Library</a></ytmusic-guide-entry-renderer></div>';
  polishSidebar(doc, '/history');
  const guide = doc.getElementById('guide')!;
  const native = doc.createElement('ytmusic-guide-entry-renderer');
  const anchor = doc.createElement('a');
  anchor.href = '/history';
  anchor.textContent = 'History';
  native.appendChild(anchor);
  guide.appendChild(native);
  polishSidebar(doc, '/history');
  expect(doc.querySelector('[data-ytmd-history-link]')).toBeNull();
  expect(native.hasAttribute('data-ytmd-active-nav')).toBe(true);
  native.remove();
  polishSidebar(doc, '/history');
  expect(doc.querySelectorAll('[data-ytmd-history-link]').length).toBe(1);
});

test('reprend la taille et les alignements du bouton natif Bibliothèque', () => {
  const window = new Window({ url: 'https://music.youtube.com/' });
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<div id="guide"><ytmusic-guide-entry-renderer><tp-yt-paper-item><yt-icon></yt-icon><span id="title" style="font-size:16px;font-weight:500">Bibliothèque</span></tp-yt-paper-item></ytmusic-guide-entry-renderer></div>';
  const rect = (left: number, width: number, height: number) => ({ left, right: left + width, width, height, x: left, y: 0, top: 0, bottom: height, toJSON: () => ({}) });
  doc.getElementById('guide')!.getBoundingClientRect = () => rect(0, 250, 200);
  doc.querySelector('tp-yt-paper-item')!.getBoundingClientRect = () => rect(8, 234, 48);
  doc.querySelector('yt-icon')!.getBoundingClientRect = () => rect(24, 24, 24);
  doc.getElementById('title')!.getBoundingClientRect = () => rect(68, 100, 20);
  polishSidebar(doc, '/');
  const link = doc.querySelector<HTMLAnchorElement>('[data-ytmd-history-link]')!;
  expect(link.style.getPropertyValue('--ytmd-history-height')).toBe('48px');
  expect(link.style.getPropertyValue('--ytmd-history-left')).toBe('8px');
  expect(link.style.getPropertyValue('--ytmd-history-right')).toBe('8px');
  expect(link.style.getPropertyValue('--ytmd-history-padding')).toBe('16px');
  expect(link.style.getPropertyValue('--ytmd-history-gap')).toBe('20px');
  expect(link.style.getPropertyValue('--ytmd-history-font-size')).toBe('16px');
});

test('le bouton Historique passe en colonne puis retrouve sa géométrie étendue', () => {
  const window = new Window({ url: 'https://music.youtube.com/' });
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<div id="guide"><ytmusic-guide-entry-renderer><tp-yt-paper-item><yt-icon></yt-icon><span id="title" style="font-size:10px">Bibliothèque</span></tp-yt-paper-item></ytmusic-guide-entry-renderer></div>';
  const rect = (left: number, top: number, width: number, height: number) => ({
    left, top, right: left + width, bottom: top + height, width, height,
    x: left, y: top, toJSON: () => ({}),
  });
  let compact = true;
  doc.getElementById('guide')!.getBoundingClientRect = () => rect(0, 0, compact ? 72 : 240, 400);
  doc.querySelector('tp-yt-paper-item')!.getBoundingClientRect = () => rect(8, 10, compact ? 56 : 224, compact ? 64 : 48);
  doc.querySelector('yt-icon')!.getBoundingClientRect = () => rect(24, 22, 24, 24);
  doc.getElementById('title')!.getBoundingClientRect = () => compact
    ? rect(10, 50, 52, 12) : rect(68, 24, 100, 20);
  polishSidebar(doc, '/history');
  const link = doc.querySelector<HTMLAnchorElement>('[data-ytmd-history-link]')!;
  expect(link.hasAttribute('data-ytmd-history-compact')).toBe(true);
  expect(link.style.getPropertyValue('--ytmd-history-width')).toBe('56px');
  expect(link.style.getPropertyValue('--ytmd-history-padding')).toBe('0px');
  expect(link.style.getPropertyValue('--ytmd-history-gap')).toBe('4px');
  expect(link.textContent).toBe('Historique');
  expect(link.getAttribute('aria-current')).toBe('page');
  compact = false;
  polishSidebar(doc, '/library');
  expect(link.hasAttribute('data-ytmd-history-compact')).toBe(false);
  expect(link.style.getPropertyValue('--ytmd-history-width')).toBe('224px');
  expect(link.style.getPropertyValue('--ytmd-history-padding')).toBe('16px');
  expect(link.style.getPropertyValue('--ytmd-history-gap')).toBe('20px');
  expect(link.hasAttribute('aria-current')).toBe(false);
  expect(doc.querySelectorAll('[data-ytmd-history-link]').length).toBe(1);
});

test('filtre les quatre actions du compte et restaure les lignes recyclées', () => {
  const doc = new Window().document as unknown as Document;
  const menu = doc.createElement('ytmusic-multi-page-menu-renderer');
  doc.body.append(menu);
  const hidden = ['Obtenir Music Premium', 'Conditions d’utilisation et confidentialité',
    'Aide', 'Envoyer des commentaires', 'Terms & Privacy Policy', 'Get YouTube Premium', 'Send feedback'];
  const kept = ['Votre chaîne', 'Changer de compte', 'Se déconnecter', 'Importer de la musique',
    'Historique', 'Paramètres', 'Gérer votre compte Google'];
  for (const name of [...hidden, ...kept]) {
    const row = doc.createElement('yt-compact-link-renderer');
    const label = doc.createElement('yt-formatted-string');
    label.textContent = name;
    row.append(label);
    menu.append(row);
  }
  filterAccountMenu(menu);
  const rows = Array.from(menu.querySelectorAll<HTMLElement>('yt-compact-link-renderer'));
  expect(rows.filter(row => row.style.display !== 'none').map(row => row.textContent)).toEqual(kept);
  rows[0].textContent = 'Paramètres';
  filterAccountMenu(menu);
  expect(rows[0].style.display).toBe('');
});
