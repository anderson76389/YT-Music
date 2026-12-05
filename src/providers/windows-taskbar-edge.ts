import { screen, type BrowserWindow } from 'electron';

import { taskbarRevealShape } from './windows-taskbar-geometry';

/** Keep the OS's auto-hide activation strip available on maximized
 * frameless windows. Do not change the user's taskbar, window size, z-order
 * or true fullscreen behavior. No mouse polling or external process. */
export function setupWindowsTaskbarEdge(win: BrowserWindow): void {
  if (process.platform !== 'win32') return;
  let previous = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    timer = undefined;
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const shape = win.isMaximized() && !win.isFullScreen() && !win.webContents.isDestroyed() &&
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
  for (const event of ['maximize', 'unmaximize', 'resize', 'move', 'restore', 'show', 'enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen'] as const) {
    win.on(event, schedule);
  }
  screen.on('display-metrics-changed', schedule);
  screen.on('display-added', schedule);
  screen.on('display-removed', schedule);
  win.once('closed', () => {
    if (timer !== undefined) clearTimeout(timer);
    screen.removeListener('display-metrics-changed', schedule);
    screen.removeListener('display-added', schedule);
    screen.removeListener('display-removed', schedule);
  });
  schedule();
}
