import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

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
    const rows = () => page.evaluate(async () =>
      (await window.ipcRenderer.invoke('get-menu')).items[0].submenu.items);
    const initial = await rows();
    const expected = ["album-actions","album-color-theme","ambient-mode","anti-pause","audio-compressor","blur-nav-bar","captions-selector","crossfade","custom-output-device","disable-autoplay","do-not-track","downloader","equalizer","exponential-volume","in-app-menu","navigation","notifications","picture-in-picture","playback-speed","precise-volume","quality-changer","skip-disliked-songs","skip-silences","sponsorblock","taskbar-mediacontrol","transparent-player","tuna-obs","unobtrusive-player","video-toggle","visualizer"];
    const ids = initial.map(row => row.id.replace(/^ytmd-plugin:/, '')).sort();
    console.log('WINDOWS_PLUGINS', ids.join(','));
    assert.deepEqual(ids, expected.sort());
    const errors = [];
    page.on('pageerror', err => errors.push(String(err)));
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
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
}
