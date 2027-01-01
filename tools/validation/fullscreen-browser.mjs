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
  // In the app our sheet has the user origin and loses to the site's own
  // resets. Reproduce that with defaults stronger than any plain rule.
  await page.addStyleTag({ content: `
    html:not(#a#b#c) .ytmd-fullscreen-ui :is(div, span, button, input) {
      margin:0; padding:0; border:2px outset buttonborder; border-radius:0; background:buttonface; color:buttontext; appearance:auto;
    }
  ` });
  await page.evaluate(async () => {
    const { setupFullscreenPlayer } = await import('/src/providers/fullscreen-player.ts');
    const { setupVideoPresentation } = await import('/src/providers/video-presentation.ts');
    document.body.className = 'transparent-player transparent-background-color ytmd-inline-menu';
    document.body.innerHTML = `<ytmusic-app><ytmusic-app-layout id="layout" player-visible player-page-open>
      <ytmusic-nav-bar slot="nav-bar"></ytmusic-nav-bar>
      <ytmusic-player-page id="player-page" slot="player-page"><ytmusic-player id="player" playback-mode="OMV_PREFERRED">
        <div id="song-video"><div class="player-wrapper"><div id="movie_player"><div class="html5-video-container">
        <video style="width:640px;height:auto;left:0;top:20px"></video></div></div></div></div></ytmusic-player></ytmusic-player-page>
      <ytmusic-player-bar slot="player-bar"><button class="fullscreen-button">Plein écran</button><button class="exit-fullscreen-button">Quitter</button>
      <button class="previous-button"></button><button class="next-button"></button><button class="shuffle"></button></ytmusic-player-bar>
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
    // The real page removes its own bar while a video is fullscreen.
    const nativeStyle = document.createElement('style');
    nativeStyle.textContent = "#layout[player-ui-state='FULLSCREEN'] ytmusic-player-bar { display:none }";
    document.head.append(nativeStyle);
    const bar = document.querySelector('ytmusic-player-bar');
    window.actions = [];
    for (const name of ['previous-button', 'next-button']) bar.querySelector('.' + name).onclick = () => window.actions.push(name);
    bar.querySelector('.shuffle').onclick = () => bar.toggleAttribute('shuffle-on');
    let mode = 0;
    const modes = ['NONE', 'ALL', 'ONE'];
    bar.onRepeatButtonClick = () => { mode = (mode + 1) % 3; };
    bar.getState = () => ({ queue: { repeatMode: modes[mode] } });
    const api = document.getElementById('movie_player');
    const media = document.querySelector('video');
    window.playback = { state: 1, position: 65 };
    const change = (state, event) => { window.playback.state = state; media.dispatchEvent(new Event(event)); };
    Object.assign(api, {
      getPlayerState: () => window.playback.state,
      playVideo: () => change(1, 'play'),
      pauseVideo: () => change(2, 'pause'),
      getCurrentTime: () => window.playback.position,
      getDuration: () => 245,
      seekTo: value => { window.playback.position = value; },
    });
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
  const ui = '.ytmd-fullscreen-ui';
  const control = name => page.locator('.ytmd-fullscreen-' + name);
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

  await waitOpacity(ui, '0');
  await page.mouse.move(500, 300);
  await page.mouse.move(520, 320);
  await waitOpacity(ui, '1');
  assert.equal(await bar.isVisible(), false, 'The native bar must not be shown twice');

  await control('previous').click();
  await control('next').click();
  assert.deepEqual(await page.evaluate(() => window.actions), ['previous-button', 'next-button']);
  const pressed = name => control(name).getAttribute('aria-pressed');
  assert.equal(await pressed('shuffle'), 'false');
  await control('shuffle').click();
  assert.equal(await pressed('shuffle'), 'true');
  assert.equal(await pressed('repeat'), 'false');
  await control('repeat').click();
  assert.equal(await control('repeat').getAttribute('aria-label'), 'Répéter la file');
  await control('repeat').click();
  assert.equal(await control('repeat').getAttribute('aria-label'), 'Répéter le titre');
  assert.equal(await control('elapsed').textContent(), '1:05');
  assert.equal(await control('duration').textContent(), '4:05');
  const track = await control('seek').boundingBox();
  await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
  assert.ok(Math.abs(await page.evaluate(() => window.playback.position) - 122) <= 2);

  // Playing: hidden after a while. Pausing brings them back, and they stay.
  await page.mouse.move(500, 300);
  await waitOpacity(ui, '0');
  await page.evaluate(() => document.getElementById('movie_player').pauseVideo());
  await waitOpacity(ui, '1');
  assert.equal(await control('play').getAttribute('aria-label'), 'Lecture');
  await page.waitForTimeout(3000);
  await waitOpacity(ui, '1');
  for (const name of ['shuffle', 'previous', 'play', 'next', 'repeat', 'close']) {
    const style = await control(name).evaluate(el => {
      const { appearance, borderTopWidth, borderRadius } = getComputedStyle(el);
      return { appearance, borderTopWidth, borderRadius };
    });
    assert.deepEqual(style, { appearance: 'none', borderTopWidth: '0px', borderRadius: '50%' }, name);
  }
  // No native (always white) tooltip: ours follow the Windows theme.
  assert.equal(await page.locator(`${ui} [title]`).count(), 0);
  await control('next').hover();
  for (const [colorScheme, expected] of [['light', '255, 255, 255'], ['dark', '18, 18, 18']]) {
    await page.emulateMedia({ colorScheme });
    const surfaces = await page.evaluate(() => [
      getComputedStyle(document.querySelector('.ytmd-fullscreen-play')).backgroundColor,
      getComputedStyle(document.querySelector('.ytmd-fullscreen-next'), '::before').backgroundColor,
    ]);
    assert.ok(surfaces.every(color => color.includes(expected)), colorScheme + ' ' + surfaces);
    await page.waitForTimeout(200);
    if (process.env.FULLSCREEN_SCREENSHOT) await page.screenshot({ path: process.env.FULLSCREEN_SCREENSHOT.replace('.png', `-${colorScheme}.png`) });
  }
  await control('play').click();
  assert.equal(await control('play').getAttribute('aria-label'), 'Pause');
  await control('close').click();
  await left();
  assert.equal(await page.locator(ui).count(), 0);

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
  console.log('FULLSCREEN_BROWSER_PASS: full picture, controls, pause, close, Escape, resync, quality');
}
