import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { BrowserWindow } from 'electron';

const run = promisify(execFile);

// For transparent windows on Windows, Electron can change the bounds to the
// display while isFullScreen() still returns false. Track the command across
// menu rebuilds, and keep the normal bounds out of the fullscreen resize.
type RestoreState = { bounds: Electron.Rectangle; maximized: boolean };
const presentations = new WeakMap<BrowserWindow, {
  restore?: RestoreState;
  changed?: () => void;
}>();

export function registerTransparentFullscreen(win: BrowserWindow): void {
  presentations.set(win, {});
  win.on('leave-full-screen', () => {
    const state = presentations.get(win);
    if (state) state.restore = undefined;
  });
}

export function isWindowFullscreen(win: BrowserWindow): boolean {
  return win.isFullScreen() || !!presentations.get(win)?.restore;
}

export function transparentFullscreenCommand(win: BrowserWindow): (() => void) | undefined {
  const state = presentations.get(win);
  if (!state) return;
  return () => {
    const previous = state.restore;
    if (previous || win.isFullScreen()) {
      const needsRestore = !win.isFullScreen();
      win.setFullScreen(false);
      state.restore = undefined;
      if (previous && needsRestore) {
        win.setBounds(previous.bounds);
        if (previous.maximized) win.maximize();
      }
    } else {
      const maximized = win.isMaximized();
      state.restore = { bounds: maximized ? win.getNormalBounds() : win.getBounds(), maximized };
      win.setFullScreen(true);
    }
    state.changed?.();
  };
}

// Keep Explorer's taskbar above a maximized frameless window. Let Windows
// own the work area instead of cutting a permanent strip out of the window.
export function setupWindowsTaskbarOrder(win: BrowserWindow): Promise<boolean> {
  const handle = win.getNativeWindowHandle().readBigUInt64LE().toString();
  const helper = join(process.resourcesPath, 'taskbar-window.exe');
  let htmlFullscreen = false;
  let applied: boolean | undefined;
  let pending = Promise.resolve(true);
  const update = () => {
    pending = pending.then(async () => {
      if (win.isDestroyed()) return false;
      const fullscreen = htmlFullscreen || isWindowFullscreen(win);
      if (applied === fullscreen) return true;
      try {
        await run(helper, [handle, String(process.pid), fullscreen ? 'fullscreen' : 'windowed'], {
          windowsHide: true, timeout: 5000,
        });
        applied = fullscreen;
        return true;
      } catch (error) {
        console.warn('[YT Music] Windows taskbar order unavailable', error);
        return false;
      }
    });
    return pending;
  };
  const presentation = presentations.get(win);
  if (presentation) presentation.changed = () => { void update(); };
  win.on('enter-full-screen', () => { void update(); });
  win.on('leave-full-screen', () => { void update(); });
  win.webContents.on('enter-html-full-screen', () => { htmlFullscreen = true; void update(); });
  win.webContents.on('leave-html-full-screen', () => { htmlFullscreen = false; void update(); });
  return update();
}
