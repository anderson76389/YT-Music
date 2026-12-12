import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { screen, type BrowserWindow } from 'electron';

import { coversWorkArea } from './windows-taskbar-geometry';

const run = promisify(execFile);

// Explorer can classify a maximized borderless HWND as fullscreen even if
// its bottom pixels are clipped. Set NonRudeHWND before the first show.
export function setupWindowsTaskbarOrder(win: BrowserWindow): Promise<boolean> {
  const handle = win.getNativeWindowHandle().readBigUInt64LE().toString();
  const helper = join(process.resourcesPath, 'taskbar-window.exe');
  let htmlFullscreen = false;
  let applied: boolean | undefined;
  let pending = Promise.resolve(true);
  let fitTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleFit = () => {
    if (fitTimer !== undefined) clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      fitTimer = undefined;
      pending = pending.then(async (ready) => {
        if (!ready || win.isDestroyed() || !win.isVisible() || win.isMinimized() ||
            htmlFullscreen || win.isFullScreen()) return ready;
        const bounds = win.getBounds();
        const display = screen.getDisplayMatching(bounds);
        if (!win.isMaximized() && !coversWorkArea(bounds, display.bounds)) return ready;
        try {
          await run(helper, [handle, String(process.pid), 'fit'], { windowsHide: true, timeout: 5000 });
        } catch (error) {
          console.warn('[YT Music] Taskbar bounds unavailable', error);
        }
        return ready;
      });
    }, 100);
  };
  const update = () => {
    pending = pending.then(async () => {
      if (win.isDestroyed()) return false;
      const fullscreen = htmlFullscreen || win.isFullScreen();
      if (applied === fullscreen) return true;
      try {
        await run(helper, [handle, String(process.pid), fullscreen ? 'fullscreen' : 'windowed'], {
          windowsHide: true, timeout: 5000,
        });
        applied = fullscreen;
        if (!fullscreen && !win.isDestroyed()) scheduleFit();
        return true;
      } catch (error) {
        console.warn('[YT Music] Windows taskbar order unavailable', error);
        return false;
      }
    });
    return pending;
  };
  win.on('enter-full-screen', () => { void update(); });
  win.on('leave-full-screen', () => { void update(); });
  win.webContents.on('enter-html-full-screen', () => { htmlFullscreen = true; void update(); });
  win.webContents.on('leave-html-full-screen', () => { htmlFullscreen = false; void update(); });
  win.on('show', scheduleFit);
  win.on('maximize', scheduleFit);
  win.on('restore', scheduleFit);
  win.on('moved', scheduleFit);
  win.on('focus', scheduleFit);
  win.on('resized', scheduleFit);
  win.once('closed', () => {
    if (fitTimer !== undefined) clearTimeout(fitTimer);
  });
  return update();
}
