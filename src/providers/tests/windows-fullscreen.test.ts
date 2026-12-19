import { expect, test } from '@playwright/test';
import type { BrowserWindow } from 'electron';

import {
  isWindowFullscreen,
  registerTransparentFullscreen,
  transparentFullscreenCommand,
} from '../windows-taskbar-order';

test('transparent fullscreen survives a menu rebuild even when the native flag stays false', () => {
  const normal = { x: -1200, y: 80, width: 900, height: 600 };
  const display = { x: -1920, y: 0, width: 1920, height: 1080 };
  let bounds = normal;
  const calls: boolean[] = [];
  const win = {
    on() {},
    getBounds: () => bounds,
    isFullScreen: () => false,
    isMaximized: () => false,
    setFullScreen(value: boolean) {
      calls.push(value);
      if (value) bounds = display;
    },
    setBounds(value: Electron.Rectangle) { bounds = value; },
  } as unknown as BrowserWindow;
  expect(transparentFullscreenCommand(win)).toBeUndefined();
  registerTransparentFullscreen(win);
  transparentFullscreenCommand(win)!();
  expect(isWindowFullscreen(win)).toBe(true);
  expect(bounds).toEqual(display);
  transparentFullscreenCommand(win)!();
  expect(isWindowFullscreen(win)).toBe(false);
  expect(bounds).toEqual(normal);
  expect(calls).toEqual([true, false]);
});
