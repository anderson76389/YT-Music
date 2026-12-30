import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** Simplified YouTube Music player, with the real styles and controllers. */
export async function checkFullscreen(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addStyleTag({ content: `
    ytmusic-player-page, ytmusic-player, ytmusic-nav-bar { display:block }
    ytmusic-app-layout > [slot='player-page'] { position:fixed; top:64px; left:0; width:100% }
    ytmusic-player { width:640px; height:360px }
    #movie_player { position:relative; width:100%; height:100%; overflow:hidden }
    .html5-video-container { position:relative }
    video { position:absolute; background:teal }
  ` });
  for (const file of ['src/music-player.css', 'src/plugins/in-app-menu/titlebar.css',
    'src/plugins/transparent-player/style.css']) {
    await page.addStyleTag({ content: await readFile(file, 'utf8') });
  }
  await page.evaluate(async () => {
    const { setupFullscreenPlayer } = await import('/src/providers/fullscreen-player.ts');
    const { setupVideoPresentation } = await import('/src/providers/video-presentation.ts');
    document.body.className = 'transparent-player transparent-background-color ytmd-inline-menu';
    document.body.innerHTML = `<ytmusic-app><ytmusic-app-layout id="layout" player-visible player-page-open>
      <ytmusic-nav-bar slot="nav-bar"></ytmusic-nav-bar>
      <ytmusic-player-page id="player-page" slot="player-page"><ytmusic-player id="player" playback-mode="OMV_PREFERRED">
        <div id="song-video"><div class="player-wrapper"><div id="movie_player"><div class="html5-video-container">
        <video style="width:640px;height:auto;left:0;top:20px"></video></div></div></div></div></ytmusic-player></ytmusic-player-page>
      <ytmusic-player-bar slot="player-bar"><button class="fullscreen-button">Plein écran</button><button class="exit-fullscreen-button">Quitter</button></ytmusic-player-bar>
      </ytmusic-app-layout></ytmusic-app>`;
    const player = document.querySelector('ytmusic-player');
    const layout = document.getElementById('layout');
    const setState = state => { for (const el of [player, layout]) el.setAttribute('player-ui-state', state); };
    document.querySelector('.fullscreen-button').onclick = async () => {
      await document.documentElement.requestFullscreen();
      setState('FULLSCREEN');
    };
    document.querySelector('.exit-fullscreen-button').onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      setState('PLAYER_PAGE_OPEN');
    };
    Object.defineProperty(document.querySelector('video'), 'videoWidth', { value: 1920 });
    window.mainConfig = { get: () => 'best' };
    window.ipcRenderer = { on() {}, removeListener() {} };
    const listeners = {};
    window.quality = { current: 'medium', requests: [], emit: name => listeners[name]?.() };
    setupVideoPresentation({
      getPlayerResponse: () => ({ videoDetails: { videoId: 'clip', musicVideoType: 'MUSIC_VIDEO_TYPE_OMV' } }),
      getAvailableQualityLevels: () => ['hd1080', 'hd720', 'medium', 'auto'],
      getPlaybackQuality: () => window.quality.current,
      setPlaybackQualityRange: (...range) => window.quality.requests.push(range),
      setPlaybackQuality() {},
      addEventListener: (name, listener) => { listeners[name] = listener; },
      removeEventListener() {},
    });
    window.windowExits = 0;
    setupFullscreenPlayer(document, { leaveWindowFullscreen: () => { window.windowExits++; } });
  });

  const bar = page.locator('ytmusic-player-bar');
  const exit = page.locator('.ytmd-exit-fullscreen');
  const opacity = locator => locator.evaluate(el => getComputedStyle(el).opacity);
  const waitOpacity = (selector, value) => page.waitForFunction(({ selector, value }) =>
    getComputedStyle(document.querySelector(selector)).opacity === value, { selector, value }, { timeout: 5000 });
  const enter = async () => {
    await bar.hover();
    await page.locator('.fullscreen-button').click();
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-ytmd-video-fullscreen') &&
      document.querySelector('ytmusic-player').getAttribute('player-ui-state') === 'FULLSCREEN');
  };
  const left = () => page.waitForFunction(() => !document.fullscreenElement &&
    !document.documentElement.hasAttribute('data-ytmd-video-fullscreen') &&
    document.querySelector('ytmusic-player').getAttribute('player-ui-state') === 'PLAYER_PAGE_OPEN', null, { timeout: 3000 });

  await enter();
  const size = await page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('video').getBoundingClientRect();
    return { video: [x, y, width, height], screen: [0, 0, innerWidth, innerHeight] };
  });
  assert.deepEqual(size.video, size.screen, 'The video must cover the whole screen');

  // Clicking the button leaves focus in the bar: it must still hide.
  await waitOpacity('ytmusic-player-bar', '0');
  assert.equal(await opacity(exit), '0');
  await page.mouse.move(500, 300);
  await page.mouse.move(520, 320);
  await waitOpacity('ytmusic-player-bar', '1');
  await waitOpacity('.ytmd-exit-fullscreen', '1');
  if (process.env.FULLSCREEN_SCREENSHOT) await page.screenshot({ path: process.env.FULLSCREEN_SCREENSHOT });
  await exit.click();
  await left();
  assert.equal(await exit.count(), 0);

  await enter();
  await page.keyboard.press('Escape');
  await left();

  // The browser alone left fullscreen: the page must follow.
  await enter();
  await page.evaluate(() => document.exitFullscreen());
  await left();

  assert.equal(await page.evaluate(() => window.windowExits), 0);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.windowExits), 1);

  const requests = await page.evaluate(async () => {
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    window.quality.requests.length = 0;
    for (let i = 0; i < 6; i++) { window.quality.emit('onPlaybackQualityChange'); await settle(); }
    return window.quality.requests;
  });
  assert.ok(requests.length > 0 && requests.length <= 3, 'Bounded quality corrections: ' + requests.length);
  assert.deepEqual(requests[0], ['hd1080', 'hd1080']);
  console.log('FULLSCREEN_BROWSER_PASS: full picture, idle controls, button, Escape, resync, quality');
}
