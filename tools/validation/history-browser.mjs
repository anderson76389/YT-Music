import assert from 'node:assert/strict';

// Reuse the Vite origin and production styles from the guide fixture.
export async function checkHistory(page) {
  await page.addStyleTag({ content: `
    ytmusic-browse-response, ytmusic-section-list-renderer, ytmusic-shelf-renderer { display: block }
    ytmusic-responsive-list-item-renderer { display: flex; align-items: center; gap: 16px; height: 56px }
    ytmusic-responsive-list-item-renderer:hover { background: #333 }
    h2 { margin: 0; height: 40px }
  ` });
  await page.evaluate(async () => {
    const { setupHistoryPolish } = await import('/src/providers/history-polish.ts');
    history.pushState(null, '', '/history');
    document.body.innerHTML = `<ytmusic-app-layout id="layout">
      <ytmusic-browse-response><ytmusic-section-list-renderer></ytmusic-section-list-renderer></ytmusic-browse-response>
    </ytmusic-app-layout>`;
    setupHistoryPolish();
    const row = `<ytmusic-responsive-list-item-renderer>
      <img width="40" height="40" alt=""><a href="#song">Titre</a>
      <span><a href="#artist">Artiste</a> • Album</span><button>Lire</button>
    </ytmusic-responsive-list-item-renderer>`;
    const day = `<ytmusic-shelf-renderer><h2>Yesterday</h2>
      <div id="contents">${row.repeat(20)}</div></ytmusic-shelf-renderer>`;
    const section = document.querySelector('ytmusic-section-list-renderer');
    const start = performance.now();
    section.innerHTML = day.repeat(100);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.openMs = performance.now() - start;
  });
  const list = page.locator('#layout');
  const metrics = await list.evaluate(el => ({
    groups: el.querySelectorAll('[data-ytmd-history-height]').length,
    title: el.querySelector('h2').textContent,
    day: getComputedStyle(el.querySelector('#contents')).contentVisibility,
    track: getComputedStyle(el.querySelector('ytmusic-responsive-list-item-renderer')).contentVisibility,
    height: el.scrollHeight,
    openMs: window.openMs,
  }));
  console.log('HISTORY_OPEN', JSON.stringify(metrics));
  assert.equal(metrics.groups, 100);
  assert.equal(metrics.title, 'Hier');
  assert.equal(metrics.day, 'auto');
  assert.equal(metrics.track, 'visible');
  assert.equal(metrics.height, 100 * (40 + 20 * 56));

  // Compare identical wheel input with per-track and grouped rendering.
  // Log renderer CPU time, never gate CI on a shared runner's frame rate.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const taskMs = async () => (await cdp.send('Performance.getMetrics')).metrics
    .find(metric => metric.name === 'TaskDuration').value * 1000;
  const scroll = async () => {
    await list.evaluate(el => { el.scrollTop = 0; });
    await page.mouse.move(450, 450);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const start = await taskMs();
    for (let i = 0; i < 24; i++) await page.mouse.wheel(0, 480);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop >= 11519);
    for (let i = 0; i < 24; i++) await page.mouse.wheel(0, -480);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop <= 1);
    return Math.round(await taskMs() - start);
  };
  const perTrack = await page.addStyleTag({ content: `
    #contents { content-visibility: visible !important; contain-intrinsic-block-size: none !important }
    ytmusic-responsive-list-item-renderer { content-visibility: auto !important; contain-intrinsic-block-size: auto 56px !important }
    a { -webkit-app-region: no-drag }
  ` });
  const perTrackMs = await scroll();
  await perTrack.evaluate(el => el.remove());
  const groupedMs = await scroll();
  console.log('HISTORY_WHEEL', JSON.stringify({ perTrackMs, groupedMs }));
  await cdp.detach();
  await list.evaluate(el => {
    const section = el.querySelector('ytmusic-section-list-renderer');
    section.append(section.lastElementChild.cloneNode(true));
    section.lastElementChild.querySelector('h2').textContent = 'Today';
  });
  await page.waitForFunction(() => document.querySelector('ytmusic-shelf-renderer:last-child h2').textContent === 'Aujourd’hui');
  const last = list.locator('button').last();
  await last.focus();
  await page.waitForFunction(() => {
    const el = document.getElementById('layout');
    const rect = document.activeElement.getBoundingClientRect();
    return rect.bottom <= el.getBoundingClientRect().bottom + 1 && rect.top > 0;
  });
  assert.equal(await list.evaluate(el => el.scrollHeight), metrics.height + 1160);
  await last.click();
  await page.evaluate(() => {
    history.pushState(null, '', '/library');
    window.dispatchEvent(new Event('yt-navigate-finish'));
  });
  assert.equal(await list.locator('#contents').first().evaluate(el => getComputedStyle(el).contentVisibility), 'visible');
  console.log('HISTORY_BROWSER_PASS: 2000 tracks, wheel, pagination, keyboard, navigation');
}
