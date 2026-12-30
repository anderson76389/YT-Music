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
  /** State before the page itself requested fullscreen for a video. */
  videoRestore?: RestoreState;
  entered?: boolean;
  html?: boolean;
  changed?: () => void;
}>();

function currentBounds(win: BrowserWindow): RestoreState {
  const maximized = win.isMaximized();
  return { bounds: maximized ? win.getNormalBounds() : win.getBounds(), maximized };
}

export function registerWindowFullscreen(win: BrowserWindow, transparent: boolean): void {
  const state: NonNullable<ReturnType<typeof presentations.get>> = {};
  presentations.set(win, state);
  // Electron announces the change before it resizes a transparent window,
  // so the normal bounds are still readable here.
  win.on('enter-full-screen', () => {
    if (!state.restore && !state.entered) state.videoRestore = currentBounds(win);
    state.entered = true;
  });
  win.on('leave-full-screen', () => {
    state.entered = false;
    // Closing a video opened during F11 returns to F11, whose own normal
    // bounds are still needed.
    if (!state.html) state.restore = undefined;
  });
  win.webContents.on('enter-html-full-screen', () => { state.html = true; });
  win.webContents.on('leave-html-full-screen', () => {
    state.html = false;
    const previous = state.videoRestore;
    state.videoRestore = undefined;
    // A transparent maximized window comes back with the right size but
    // without its maximized state.
    if (transparent && previous?.maximized && !state.restore && !win.isFullScreen() && !win.isMaximized()) {
      win.setBounds(previous.bounds);
      win.maximize();
    }
  });
}

/** Leave F11 fullscreen. Does nothing for a window in its normal state. */
export function leaveWindowFullscreen(win: BrowserWindow): void {
  if (!isWindowFullscreen(win)) return;
  const command = windowFullscreenCommand(win);
  if (command) command();
  else win.setFullScreen(false);
}

export function isWindowFullscreen(win: BrowserWindow): boolean {
  const state = presentations.get(win);
  return win.isFullScreen() || !!state?.restore || !!state?.entered;
}

export function windowFullscreenCommand(win: BrowserWindow): (() => void) | undefined {
  const state = presentations.get(win);
  if (!state) return;
  return () => {
    // Resizing the window alone would leave the page in its fullscreen
    // player, and record the whole display as the normal bounds.
    if (state.html) {
      win.webContents.send('ytmd:exit-video-fullscreen');
      return;
    }
    const previous = state.restore;
    if (previous || win.isFullScreen()) {
      const needsRestore = !win.isFullScreen();
      win.setFullScreen(false);
      state.restore = undefined;
      state.entered = false;
      if (previous && needsRestore) {
        win.setBounds(previous.bounds);
        if (previous.maximized) win.maximize();
      }
    } else {
      state.restore = currentBounds(win);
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
