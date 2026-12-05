import { screen, type BrowserWindow } from 'electron';

import { coversWorkArea, taskbarRevealShape } from './windows-taskbar-geometry';

/** Keep the OS's auto-hide activation strip available on maximized
 * frameless windows. Do not change the user's taskbar, window size, z-order
 * or true fullscreen behavior. No mouse polling or external process. */
export function setupWindowsTaskbarEdge(win: BrowserWindow): void {
  if (process.platform !== 'win32') return;
  let previous = '';
  let htmlFullscreen = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    timer = undefined;
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const fillsWorkArea = win.isMaximized() || coversWorkArea(bounds, display.workArea);
    const shape = fillsWorkArea && !win.isFullScreen() && !htmlFullscreen && !win.webContents.isDestroyed() &&
      !win.webContents.isCrashed()
      ? taskbarRevealShape(bounds, display.bounds, display.workArea)
      : [];
    const key = JSON.stringify(shape);
    if (key === previous) return;
    try {
      win.setShape(shape);
      previous = key;
    } catch (error) {
      console.warn('[YT Music] Windows taskbar edge unavailable', error);
    }
  };
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(update, 50);
  };
  // Windows can rebuild the native window region on these transitions,
  // even when the new rectangle has the same dimensions.
  const refresh = () => {
    previous = '';
    schedule();
  };
  // Electron's typed emitter uses overloads for each individual event.
  win.on('maximize', refresh);
  win.on('unmaximize', refresh);
  win.on('resize', schedule);
  win.on('move', schedule);
  win.on('restore', refresh);
  win.on('show', refresh);
  win.on('enter-full-screen', refresh);
  win.on('leave-full-screen', refresh);
  win.webContents.on('enter-html-full-screen', () => {
    htmlFullscreen = true;
    schedule();
  });
  win.webContents.on('leave-html-full-screen', () => {
    htmlFullscreen = false;
    schedule();
  });
  screen.on('display-metrics-changed', refresh);
  screen.on('display-added', schedule);
  screen.on('display-removed', schedule);
  win.once('closed', () => {
    if (timer !== undefined) clearTimeout(timer);
    screen.removeListener('display-metrics-changed', refresh);
    screen.removeListener('display-added', schedule);
    screen.removeListener('display-removed', schedule);
  });
  schedule();
}
