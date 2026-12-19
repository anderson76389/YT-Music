import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { BrowserWindow } from 'electron';

const run = promisify(execFile);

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
      const fullscreen = htmlFullscreen || win.isFullScreen();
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
  win.on('enter-full-screen', () => { void update(); });
  win.on('leave-full-screen', () => { void update(); });
  win.webContents.on('enter-html-full-screen', () => { htmlFullscreen = true; void update(); });
  win.webContents.on('leave-html-full-screen', () => { htmlFullscreen = false; void update(); });
  return update();
}
