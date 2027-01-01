import assert from 'node:assert/strict';

// Real wheel input, local covers and native-shaped rows. rAF samples renderer
// pacing, not GPU presentation. Don't turn a shared CI runner into an FPS gate.
export async function checkFastWheel(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addStyleTag({ content: `
    ytmusic-browse-response, ytmusic-section-list-renderer, ytmusic-shelf-renderer { display: block }
    ytmusic-responsive-list-item-renderer { display: flex; align-items: center; gap: 20px; height: 56px }
    ytmusic-responsive-list-item-renderer:hover { background: #ccc }
    ytmusic-item-thumbnail-overlay-renderer { opacity: 0; transition: opacity 200ms }
    ytmusic-responsive-list-item-renderer:hover ytmusic-item-thumbnail-overlay-renderer { opacity: 1 }
    h2 { margin: 0; height: 40px }
    #nav-bar-background { position: fixed; top: 0; width: 100%; height: 64px; z-index: 1 }
    #layout[scrolled] #nav-bar-background { opacity: 0.6; background: black }
    #layout[scrolled] #nav-bar-background::before { content: ''; background: black }
  ` });
  await page.evaluate(async () => {
    await import('/src/plugins/transparent-player/style.css');
    const { setupHistoryPolish } = await import('/src/providers/history-polish.ts');
    history.pushState(null, '', '/history');
    document.body.innerHTML = `<ytmusic-app-layout id="layout"><div id="nav-bar-background"></div>
      <ytmusic-browse-response><ytmusic-section-list-renderer></ytmusic-section-list-renderer></ytmusic-browse-response>
    </ytmusic-app-layout>`;
    const layout = document.getElementById('layout');
    const section = layout.querySelector('ytmusic-section-list-renderer');
    const cover = document.createElement('canvas');
    cover.width = cover.height = 96;
    const ctx = cover.getContext('2d');
    ctx.fillStyle = '#438';
    ctx.fillRect(0, 0, 96, 96);
    ctx.fillStyle = '#eee';
    ctx.font = '56px sans-serif';
    ctx.fillText('♫', 20, 64);
    const row = `<ytmusic-responsive-list-item-renderer>
      <yt-img-shadow><img width="40" height="40" src="${cover.toDataURL()}"></yt-img-shadow>
      <ytmusic-item-thumbnail-overlay-renderer><button>Lire</button></ytmusic-item-thumbnail-overlay-renderer>
      <a href="#song">Titre</a><span><a href="#artist">Artiste</a> • Album</span>
      <span>3:45</span><button>Menu</button>
    </ytmusic-responsive-list-item-renderer>`;
    const day = document.createElement('ytmusic-shelf-renderer');
    day.innerHTML = '<h2>Yesterday</h2><div id="contents">' + row.repeat(48) + '</div>';
    for (let i = 0; i < 80; i++) section.append(day.cloneNode(true));
    window.stopHistory = setupHistoryPolish();
    window.startBurst = () => {
      const frames = [];
      let id;
      const sample = time => {
        frames.push(time);
        id = requestAnimationFrame(sample);
      };
      id = requestAnimationFrame(sample);
      let events = 0;
      const paginate = () => {
        events++;
        if (events === 12 || events === 28) section.append(day.cloneNode(true));
      };
      layout.addEventListener('scroll', paginate, { passive: true });
      window.finishBurst = () => {
        cancelAnimationFrame(id);
        layout.removeEventListener('scroll', paginate);
        return { frames, events };
      };
    };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const taskMs = async () => (await cdp.send('Performance.getMetrics')).metrics
    .find(metric => metric.name === 'TaskDuration').value * 1000;
  await page.mouse.move(450, 450);
  for (const glass of [false, true]) {
    await page.evaluate(enabled => {
      for (const name of ['transparent-background-color', 'transparent-player-backdrop-filter', 'transparent-player', 'ytmd-inline-menu']) {
        document.body.classList.toggle(name, enabled);
      }
    }, glass);
    await page.waitForFunction(() => document.querySelector('ytmusic-shelf-renderer:last-child h2').textContent === 'Hier');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const start = await taskMs();
    await page.evaluate(() => window.startBurst());
    for (let i = 0; i < 48; i++) await page.mouse.wheel(0, 1440);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop >= 69119);
    for (let i = 0; i < 48; i++) await page.mouse.wheel(0, -1440);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop <= 1);
    const { frames, events } = await page.evaluate(() => window.finishBurst());
    const cpuMs = Math.round(await taskMs() - start);
    const gaps = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
    assert.ok(gaps.length && events >= 28);
    console.log('HISTORY_FAST_WHEEL', JSON.stringify({
      glass, events, cpuMs, frames: gaps.length,
      fps: +(1000 * gaps.length / (frames.at(-1) - frames[0])).toFixed(2),
      p95Ms: +gaps[Math.ceil(gaps.length * 0.95) - 1].toFixed(2),
      worstMs: +gaps.at(-1).toFixed(2),
      over17ms: gaps.filter(ms => ms > 17).length,
    }));
    await page.waitForFunction(() => document.querySelector('ytmusic-shelf-renderer:last-child h2').textContent === 'Hier');
    const days = glass ? 84 : 82;
    assert.equal(await page.locator('[data-ytmd-history-height]').count(), days);
    assert.equal(await page.locator('#nav-bar-background').evaluate(el => getComputedStyle(el).backdropFilter),
      glass ? 'blur(8px)' : 'none');
    assert.equal(await page.locator('#layout').evaluate(el => el.scrollHeight), days * (40 + 48 * 56));
  }
  // Check effects separately so style reads don't distort the measurements.
  assert.equal(await page.evaluate(() => {
    const layout = document.getElementById('layout');
    layout.setAttribute('scrolled', '');
    layout.dispatchEvent(new Event('scroll'));
    const bar = document.getElementById('nav-bar-background');
    const style = getComputedStyle(bar);
    return [style.backdropFilter, style.opacity, style.backgroundColor, getComputedStyle(bar, '::before').backgroundColor].join('|');
  }), 'blur(8px)|1|rgba(0, 0, 0, 0)|rgba(0, 0, 0, 0)');
  await page.evaluate(async () => {
    await import('/src/plugins/blur-nav-bar/style.css');
    const section = document.querySelector('ytmusic-section-list-renderer');
    const replacement = document.createElement('ytmusic-section-list-renderer');
    replacement.innerHTML = '<ytmusic-shelf-renderer><div id="header" class="ytmusic-item-section-renderer"></div><div id="contents"></div></ytmusic-shelf-renderer>';
    section.replaceWith(replacement);
  });
  await page.evaluate(() => {
    document.querySelector('#header').innerHTML = '<h2>Today</h2>';
    document.querySelector('#contents').innerHTML = '<ytmusic-responsive-list-item-renderer></ytmusic-responsive-list-item-renderer>'.repeat(3);
  });
  await page.waitForFunction(() => document.querySelector('#header h2').textContent === 'Aujourd’hui' &&
    document.querySelector('#contents').getAttribute('data-ytmd-history-height') === '168');
  assert.deepEqual(await page.locator('#header').evaluate(el => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.backdropFilter];
  }), ['rgba(0, 0, 0, 0)', 'none']);
  // A real shortcut and real paint intervals, with a short, simulated
  // continuation. Check the probe separately from the benchmark above.
  await page.evaluate(async () => {
    const { installHistoryProbe } = await import('/src/providers/history-probe.ts');
    installHistoryProbe();
    const section = document.querySelector('ytmusic-section-list-renderer');
    section.append(...Array.from({ length: 10 }, () => section.firstElementChild.cloneNode(true)));
  });
  const shortcut = 'Control+Shift+F8';
  await page.keyboard.press(shortcut);
  await page.getByText('Mesure en cours', { exact: false }).waitFor();
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(() => document.getElementById('layout').scrollTop > 0);
  await page.evaluate(() => {
    const list = document.querySelector('ytmusic-shelf-renderer:last-child #contents');
    list.append(...Array.from({ length: 12 }, () => list.firstElementChild.cloneNode(true)));
  });
  await page.waitForFunction(() => document.querySelector('ytmusic-shelf-renderer:last-child #contents')
    .getAttribute('data-ytmd-history-height') === '840');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.press(shortcut);
  const report = page.getByRole('button', { name: /Historique · 33 → 45 titres/ });
  const summary = await report.innerText({ timeout: 3000 });
  assert.match(summary, /blur\(8px\)/);
  assert.match(summary, /Ajouts · [0-9.]+ FPS/);
  assert.doesNotMatch(summary, /Test incomplet/);
  await report.click();
  await page.keyboard.press(shortcut);
  await page.evaluate(() => window.dispatchEvent(new Event('yt-navigate-finish')));
  assert.equal(await page.getByText('Mesure en cours', { exact: false }).count(), 0);
  console.log('HISTORY_PROBE_PASS');
  await cdp.detach();
  await page.evaluate(() => window.stopHistory());
}
