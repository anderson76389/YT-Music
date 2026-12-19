import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

// Exercise the transparent BrowserWindow itself, including native fullscreen.
// Electron reports the window and display in DIP. Allow one DIP for rounding.
async function verifyWindowBounds(app, page) {
  const win = await app.browserWindow(page);
  const display = await app.evaluate(({ screen }) => screen.getPrimaryDisplay());
  const initial = await win.evaluate(w => w.getBounds());
  const toggle = async () => {
    const toggled = await page.evaluate(async () => {
      const menu = await window.ipcRenderer.invoke('get-menu');
      const entry = menu.items.flatMap(item => item.submenu?.items ?? [])
        .find(item => item.id === 'ytmd-fullscreen');
      return entry && window.ipcRenderer.invoke('peard:menu-event', entry.ytmdPath);
    });
    assert.equal(toggled, true, 'Full screen menu command');
  };
  const waitForBounds = async (label, area, fullscreen, exact = false) => {
    let last;
    for (let i = 0; i < 50; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      last = await win.evaluate(w => ({ ...w.getContentBounds(), fullscreen: w.isFullScreen() }));
      const edges = [area.x - last.x, area.y - last.y,
        last.x + last.width - area.x - area.width, last.y + last.height - area.y - area.height];
      // The bounds, saved normal size and second toggle are authoritative
      // for transparent windows. Electron's flag alone can stay false.
      if ((fullscreen || !last.fullscreen) && edges.every(d => exact ? Math.abs(d) <= 1 : d >= -1)) {
        console.log('WINDOW_BOUNDS', label, JSON.stringify({ area, last }));
        return;
      }
    }
    assert.fail(label + ' ' + JSON.stringify({ area, last }));
  };
  const area = display.workArea;
  const normal = { x: area.x + 24, y: area.y + 24,
    width: Math.min(800, area.width - 48), height: Math.min(550, area.height - 48) };
  await win.evaluate((w, rect) => w.setContentBounds(rect), normal);
  await waitForBounds('normal', normal, false, true);
  await win.evaluate(w => w.maximize());
  await waitForBounds('maximized', area, false);
  await win.evaluate(w => w.unmaximize());
  await waitForBounds('restored', normal, false, true);
  const savedSize = async () => {
    await new Promise(resolve => setTimeout(resolve, 800));
    return page.evaluate(() => window.mainConfig.get('window-size'));
  };
  const before = await savedSize();
  assert.deepEqual(before, { width: normal.width, height: normal.height });
  await toggle();
  await waitForBounds('fullscreen', display.bounds, true, true);
  assert.deepEqual(await savedSize(), before, 'Fullscreen replaced the saved normal size');
  await toggle();
  await waitForBounds('after-fullscreen', normal, false, true);
  await win.evaluate((w, rect) => w.setBounds(rect), initial);
  await win.dispose();
}

// Exercise the real packaged IPC on a throwaway profile, separate from playback.
export async function verifyPluginMenus(exe, root, url, config) {
  const appData = join(root, 'plugin-check');
  const profile = join(appData, 'YT Music');
  const settings = structuredClone(config);
  settings.plugins['transparent-player'] = { enabled: true };
  for (const name of ['YT Music', 'yt-music']) {
    const dir = join(appData, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), JSON.stringify(settings));
  }
  const idsToTest = ["album-actions","album-color-theme","ambient-mode","anti-pause","audio-compressor","blur-nav-bar","captions-selector","crossfade","custom-output-device","disable-autoplay","do-not-track","downloader","equalizer","exponential-volume","in-app-menu","navigation","notifications","picture-in-picture","playback-speed","precise-volume","quality-changer","skip-disliked-songs","skip-silences","sponsorblock","taskbar-mediacontrol","transparent-player","tuna-obs","unobtrusive-player","video-toggle","visualizer"];
  const app = await electron.launch({
    executablePath: exe, args: ['--user-data-dir=' + profile],
    env: { ...process.env, APPDATA: appData }, timeout: 45000,
  });
  try {
    // Defer restart-only features. Do not patch the production executable.
    await app.evaluate(({ dialog }) => {
      const original = dialog.showMessageBox.bind(dialog);
      dialog.showMessageBox = (...args) => {
        const opts = args.at(-1);
        if (opts.type === 'info' && opts.cancelId === 1 && opts.buttons?.length === 2)
          return Promise.resolve({ response: 1, checkboxChecked: false });
        return original(...args);
      };
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    if (!page.url().startsWith(url)) await page.goto(url);
    await page.waitForFunction(() => window.bench?.playerReady() && window.ipcRenderer);
    assert.equal(await page.evaluate(() => window.mainConfig.plugins.isEnabled('transparent-player')), true);
    await verifyWindowBounds(app, page);
    const rows = () => page.evaluate(async () =>
      (await window.ipcRenderer.invoke('get-menu')).items[0].submenu.items);
    const initial = await rows();
    const expected = idsToTest;
    const ids = initial.map(row => row.id.replace(/^ytmd-plugin:/, '')).sort();
    console.log('WINDOWS_PLUGINS', ids.join(','));
    assert.deepEqual(ids, expected.sort());
    const errors = [];
    page.on('pageerror', err => errors.push(String(err.stack || err).slice(0,550)));
    const find = async id => (await rows()).find(r => r.id === 'ytmd-plugin:' + id);
    const toggle = async (id, on) => {
      const item = await find(id);
      assert.equal(item.type, 'checkbox', id);
      assert.equal(await page.evaluate(async ({ path, id }) => {
        if (!await window.ipcRenderer.invoke('peard:menu-event', path)) throw Error(id);
        return window.mainConfig.plugins.isEnabled(id);
      }, { path: item.ytmdPath, id }), on, id);
      const refreshed = await find(id);
      assert.equal(refreshed.checked, on, id);
      if (!on) assert.equal(refreshed.submenu, undefined, id);
      return refreshed;
    };
    for (const id of ids) {
      const before = await find(id);
      const changed = await toggle(id, !before.checked);
      const restored = await toggle(id, before.checked);
      const active = before.checked ? restored : changed;
      const count = active.submenu?.items.length ?? 0;
      console.log('PLUGIN_OK', id, count);
      assert.equal((await rows()).length, expected.length, id);
    }
    const transparent = await find('transparent-player');
    assert.equal(transparent.submenu?.items.length, 2);
    await page.locator('nav[data-ytmd-main-panel] [data-index="0"]').first().click();
    const row = page.locator('li[data-menu-path="' + transparent.ytmdPath + '"]');
    await row.locator('button').click();
    await page.locator('li[data-menu-path="' + transparent.submenu.items[0].ytmdPath + '"]').waitFor();
    assert.equal((await find('transparent-player')).checked, true);
    await row.locator('span').first().click();
    await page.waitForFunction(async () => !(await window.mainConfig.plugins.isEnabled('transparent-player')));
    assert.equal((await find('transparent-player')).submenu, undefined);
    console.log('PLUGIN_SPLIT_PASS');
    if (errors.length) console.log('MENU_ERRORS', JSON.stringify(errors));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
  if (process.env.BENCH_PLUGINS === 'all') {
    await verifyPluginStartup(exe, root, url, config, idsToTest);
  }
}

// Each run starts a new process so restart-only plugins are actually enabled.
// Validate local media compatibility, not the availability of remote providers.
async function verifyPluginStartup(exe, root, url, config, ids) {
  const failures = [];
  for (const id of ids) {
    const appData = join(root, 'startup-' + id);
    const profile = join(appData, 'YT Music');
    const settings = structuredClone(config);
    settings.plugins = Object.fromEntries(ids.map(name => [name, {
      enabled: name === id || name === 'in-app-menu',
    }]));
    for (const name of ['YT Music', 'yt-music']) {
      const dir = join(appData, name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'config.json'), JSON.stringify(settings));
    }
    let instance;
    const errors = [];
    try {
      instance = await electron.launch({
        executablePath: exe, timeout: 30000,
        args: ['--user-data-dir=' + profile, '--autoplay-policy=no-user-gesture-required'],
        env: { ...process.env, APPDATA: appData },
      });
      const tab = await instance.firstWindow({timeout:15000});
      tab.setDefaultTimeout(15000);
      tab.on('pageerror', err => errors.push(String(err.stack || err).slice(0,320)));
      tab.on('console', msg => {
        if (msg.type() === 'error' && /plugin|extension|API du lecteur/i.test(msg.text()))
          errors.push(msg.text().slice(0,200));
      });
      if (!tab.url().startsWith(url)) await tab.goto(url);
      await tab.waitForFunction(() => window.bench?.playerReady());
      assert.equal(await tab.evaluate(name => window.mainConfig.plugins.isEnabled(name), id), true);
      await tab.evaluate(async () => { await window.bench.resumeAudioContext(); window.bench.begin(); });
      const resumeIfBlocked = async () => {
        if (id !== 'disable-autoplay') return;
        await tab.waitForFunction(() => {
          const video = document.querySelector('video');
          return video.readyState >= 2 && video.paused;
        });
        await tab.evaluate(() => document.querySelector('video').play());
      };
      await resumeIfBlocked();
      await tab.waitForFunction(() => window.bench.snapshot().position > 1);
      await tab.evaluate(() => document.querySelector('#next-button').click());
      await resumeIfBlocked();
      await tab.waitForFunction(() => {
        const state = window.bench.snapshot();
        return state.readySerial >= 2 && state.position > 0.4 && !state.paused;
      });
      const media = await tab.evaluate(() => window.bench.snapshot());
      // Chromium rejects a pending play() if the plugin pauses before
      // decoding starts. A pause after playback starts resolves normally.
      if (id === 'disable-autoplay') {
        assert.ok(media.errors.length <= 2, 'at most one interruption per requested track');
        for (const error of media.errors) {
          assert.match(error, /^play: AbortError: The play\(\) request was interrupted by a call to pause\(\)/);
        }
        console.log('AUTOPLAY_PAUSE_AND_RESUME_OK', media.errors.length);
      } else {
        assert.deepEqual(media.errors, []);
      }
      assert.deepEqual(errors, []);
      console.log('STARTUP_OK', id);
    } catch (error) {
      failures.push(id);
      console.error('STARTUP_FAIL', id, String(error).slice(0,300), errors.slice(0,2));
    } finally {
      if (instance) await instance.close();
    }
  }
  assert.deepEqual(failures, []);
}
