import MiniPlayerHtml from '@assets/mini-player.html?asset';
import MiniPlayerPreload from '@assets/mini-player-preload.cjs?asset';
import { BrowserWindow, ipcMain, screen } from 'electron';

import { getSongControls } from './song-controls';
import { registerCallback, SongInfoEvent } from './song-info';
import { normalizeMiniVolume, type MiniPlayerState } from './mini-player-state';

const openers = new WeakMap<BrowserWindow, (nearTaskbar?: boolean) => BrowserWindow>();

export function openMiniPlayer(main: BrowserWindow, nearTaskbar = false): BrowserWindow | undefined {
  return openers.get(main)?.(nearTaskbar);
}

function placeNearTaskbar(window: BrowserWindow): void {
  const cursor = screen.getCursorScreenPoint();
  const { workArea: area } = screen.getDisplayNearestPoint(cursor);
  const [width, height] = window.getSize();
  const x = Math.max(area.x, Math.min(area.x + area.width - width, cursor.x - Math.round(width / 2)));
  const y = Math.max(area.y, Math.min(area.y + area.height - height - 8, cursor.y - height - 8));
  window.setPosition(Math.round(x), Math.round(y));
}

export function setupMiniPlayer(main: BrowserWindow): void {
  let mini: BrowserWindow | null = null;
  let ready = false;
  let artwork: Electron.NativeImage | null = null;
  let artworkDirty = false;
  const state: MiniPlayerState = {
    title: '', artist: '', cover: '', playing: false, volume: null, muted: false,
  };
  let previousState: MiniPlayerState | undefined;
  const publish = () => {
    if (ready && mini && !mini.isDestroyed()) {
      if (artworkDirty) {
        state.cover = artwork && !artwork.isEmpty()
          ? artwork.resize({ width: 144 }).toDataURL() : '';
        artworkDirty = false;
      }
      // Avoid serializing the same base64 cover and rewriting metadata on
      // every volume/play event. Initial state is complete; later messages
      // carry only changed fields.
      const patch: Partial<MiniPlayerState> = {};
      if (!previousState || previousState.title !== state.title) patch.title = state.title;
      if (!previousState || previousState.artist !== state.artist) patch.artist = state.artist;
      if (!previousState || previousState.cover !== state.cover) patch.cover = state.cover;
      if (!previousState || previousState.playing !== state.playing) patch.playing = state.playing;
      if (!previousState || previousState.volume !== state.volume) patch.volume = state.volume;
      if (!previousState || previousState.muted !== state.muted) patch.muted = state.muted;
      if (Object.keys(patch).length) mini.webContents.send('ytmd:mini-state', patch);
      previousState = { ...state };
    }
  };
  const requestState = () => {
    if (!main.isDestroyed() && !main.webContents.isDestroyed()) {
      main.webContents.send('ytmd:mini-request-state');
    }
  };
  const controls = getSongControls(main);
  const unsubscribe = registerCallback((song, event) => {
    if (event !== SongInfoEvent.VideoSrcChanged) return;
    state.title = song.title;
    state.artist = song.artist;
    artwork = song.image ?? null;
    artworkDirty = true;
    publish();
  });
  const onPlayerState = (event: Electron.IpcMainEvent, playing: unknown, volume: unknown, muted: unknown) => {
    if (main.isDestroyed() || event.sender !== main.webContents ||
        typeof playing !== 'boolean' || typeof muted !== 'boolean') return;
    const normalized = normalizeMiniVolume(volume);
    if (normalized === null) return;
    if (state.playing === playing && state.volume === normalized && state.muted === muted) return;
    state.playing = playing;
    state.volume = normalized;
    state.muted = muted;
    publish();
  };
  const onCommand = (event: Electron.IpcMainEvent, command: unknown, value: unknown) => {
    if (!mini || mini.isDestroyed() || event.sender !== mini.webContents || main.isDestroyed()) return;
    switch (command) {
      case 'ready':
        previousState = undefined;
        ready = true;
        publish();
        requestState();
        break;
      case 'close':
        mini.close();
        break;
      case 'previous':
        controls.previous();
        break;
      case 'play':
        controls.playPause();
        break;
      case 'next':
        controls.next();
        break;
      case 'volume': {
        const volume = normalizeMiniVolume(value);
        if (volume !== null) controls.setVolume(volume);
        break;
      }
      default:
        break;
    }
  };
  ipcMain.on('ytmd:mini-command', onCommand);
  ipcMain.on('ytmd:mini-player-state', onPlayerState);

  openers.set(main, (nearTaskbar = false) => {
    if (mini && !mini.isDestroyed()) {
      if (nearTaskbar) placeNearTaskbar(mini);
      mini.show();
      mini.focus();
      requestState();
      return mini;
    }
    ready = false;
    previousState = undefined;
    const window = new BrowserWindow({
      width: 300,
      height: 250,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      backgroundColor: '#171719',
      title: 'YT Music — Mini-lecteur',
      webPreferences: {
        preload: MiniPlayerPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        partition: 'ytmd-mini-player-local',
      },
    });
    mini = window;
    window.setMenu(null);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.on('preload-error', (_event, file, error) => {
      console.error('[YT Music] Mini-player preload failed', file, error);
    });
    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) {
        if (nearTaskbar) placeNearTaskbar(window);
        window.show();
      }
    });
    window.on('closed', () => {
      if (mini === window) {
        mini = null;
        ready = false;
        previousState = undefined;
        state.cover = '';
        artworkDirty = true;
      }
    });
    void window.loadFile(MiniPlayerHtml).catch((error: unknown) => {
      console.error('[YT Music] Mini-lecteur indisponible', error);
      if (!window.isDestroyed()) window.close();
    });
    return window;
  });

  main.once('closed', () => {
    unsubscribe();
    openers.delete(main);
    ipcMain.removeListener('ytmd:mini-command', onCommand);
    ipcMain.removeListener('ytmd:mini-player-state', onPlayerState);
    if (mini && !mini.isDestroyed()) mini.destroy();
  });
}
