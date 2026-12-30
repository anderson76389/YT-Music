import { EventEmitter } from 'node:events';

import { expect, test } from '@playwright/test';
import type { BrowserWindow } from 'electron';

import {
  isWindowFullscreen,
  leaveWindowFullscreen,
  registerWindowFullscreen,
  windowFullscreenCommand,
} from '../windows-taskbar-order';

const normal = { x: -1200, y: 80, width: 900, height: 600 };
const display = { x: -1920, y: 0, width: 1920, height: 1080 };

/** A transparent window on Windows: resized, but never flagged fullscreen. */
function transparentWindow(maximized = false) {
  const events = new EventEmitter();
  const page = new EventEmitter();
  const sent: string[] = [];
  let bounds = normal;
  let restore = normal;
  const win = {
    on: events.on.bind(events),
    webContents: { on: page.on.bind(page), send: (channel: string) => sent.push(channel) },
    getBounds: () => bounds,
    getNormalBounds: () => normal,
    isFullScreen: () => false,
    isMaximized: () => maximized,
    maximize() { maximized = true; },
    setFullScreen(value: boolean) {
      events.emit(value ? 'enter-full-screen' : 'leave-full-screen');
      if (value) { restore = bounds; bounds = display; maximized = false; } else bounds = restore;
    },
    setBounds(value: Electron.Rectangle) { bounds = value; },
  } as unknown as BrowserWindow;
  const video = (value: boolean) => {
    win.setFullScreen(value);
    page.emit(value ? 'enter-html-full-screen' : 'leave-html-full-screen');
  };
  return { win, sent, video };
}

test('transparent fullscreen survives a menu rebuild even when the native flag stays false', () => {
  const { win } = transparentWindow();
  expect(windowFullscreenCommand(win)).toBeUndefined();
  registerWindowFullscreen(win, true);
  windowFullscreenCommand(win)!();
  expect(isWindowFullscreen(win)).toBe(true);
  expect(win.getBounds()).toEqual(display);
  windowFullscreenCommand(win)!();
  expect(isWindowFullscreen(win)).toBe(false);
  expect(win.getBounds()).toEqual(normal);
});

test('F11 during a fullscreen video leaves the video instead of trapping the window', () => {
  const { win, sent, video } = transparentWindow();
  registerWindowFullscreen(win, true);
  video(true);
  expect(isWindowFullscreen(win)).toBe(true);
  windowFullscreenCommand(win)!();
  expect(sent).toEqual(['ytmd:exit-video-fullscreen']);
  video(false);
  expect(isWindowFullscreen(win)).toBe(false);
  expect(win.getBounds()).toEqual(normal);
});

test('a video opened during F11 returns to F11, then Escape restores the window', () => {
  const { win, video } = transparentWindow();
  registerWindowFullscreen(win, true);
  windowFullscreenCommand(win)!();
  video(true);
  video(false);
  expect(isWindowFullscreen(win)).toBe(true);
  leaveWindowFullscreen(win);
  expect(isWindowFullscreen(win)).toBe(false);
  expect(win.getBounds()).toEqual(normal);
});

test('leaving a video restores the maximized state; Escape is inert in a normal window', () => {
  const { win, video } = transparentWindow(true);
  registerWindowFullscreen(win, true);
  video(true);
  expect(win.isMaximized()).toBe(false);
  video(false);
  expect(win.isMaximized()).toBe(true);
  leaveWindowFullscreen(win);
  expect(isWindowFullscreen(win)).toBe(false);
});
