import assert from 'node:assert/strict';

export async function checkBrowse(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addStyleTag({ content: `
    ytmusic-section-list-renderer, ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer,
    ytmusic-carousel-shelf-renderer, ytmusic-player-queue { display: block }
    ytmusic-responsive-list-item-renderer, ytmusic-player-queue-item { height: 56px; display:flex; align-items:center }
    ytmusic-carousel { display:flex; gap:16px; height:200px; overflow-x:auto }
    ytmusic-two-row-item-renderer { flex:none; width:180px }
    .art { width:40px; height:40px; background:linear-gradient(45deg, maroon, teal) }
    ytmusic-two-row-item-renderer .art { display:block; height:154px; width:160px }
    .ytSpecTouchFeedbackShapeFill, .ytSpecTouchFeedbackShapeStroke { will-change: opacity }
    ytmusic-responsive-list-item-renderer[is-playlist-detail-page] { height:68px; margin-bottom:8px }
    h2 { margin:0; height:40px }
    #nav-bar-background { position:fixed; top:0; width:100%; height:64px; backdrop-filter:blur(20px) }
  ` });
  await page.evaluate(async () => {
    const { setupBrowsePerformance } = await import('/src/providers/browse-performance.ts');
    const { setupHistoryPolish } = await import('/src/providers/history-polish.ts');
    document.body.innerHTML = '<ytmusic-app-layout id="layout"><div id="nav-bar-background"></div><div id="page-manager"></div></ytmusic-app-layout>';
    const stopHistory = setupHistoryPolish();
    const stopBrowse = setupBrowsePerformance();
    window.stopBrowse = () => { stopHistory(); stopBrowse(); };
  });
  const panel = page.locator('#layout');
  for (const [route, type] of [['/', 'carousel'], ['/explore', 'carousel'], ['/library', 'list'],
    ['/search', 'list'], ['/playlist', 'playlist'], ['/watch', 'queue']]) {
    const initialHeight = await page.evaluate(async ({ route, type }) => {
      history.pushState(null, '', route);
      const layout = document.getElementById('layout');
      const manager = document.getElementById('page-manager');
      layout.scrollTop = 0;
      const item = tag => `<${tag}><span class="art"></span><button>Lire</button><a href="#album">Album</a></${tag}>`;
      const row = item('ytmusic-responsive-list-item-renderer');
      const card = item('ytmusic-two-row-item-renderer');
      const carousel = '<ytmusic-carousel-shelf-renderer><h2>Today</h2><ytmusic-carousel>' +
        card.repeat(16) + '</ytmusic-carousel></ytmusic-carousel-shelf-renderer>';
      const list = '<ytmusic-shelf-renderer><h2>Today</h2><div id="contents">' + row.repeat(32) + '</div></ytmusic-shelf-renderer>';
      // The desktop site nests #contents in a wrapper, unlike the older
      // direct-child layout. Include the native continuation in the same list.
      const track = row.replace('-renderer>', '-renderer is-playlist-detail-page>')
        .replace('Lire', '<span class="ytSpecTouchFeedbackShapeFill"></span><span class="ytSpecTouchFeedbackShapeStroke"></span>Lire');
      const playlist = '<ytmusic-playlist-shelf-renderer><div><div id="contents">' + track.repeat(1500) +
        '<ytmusic-continuation-item-renderer></ytmusic-continuation-item-renderer></div></div></ytmusic-playlist-shelf-renderer>';
      const queue = '<ytmusic-player-queue>' + item('ytmusic-player-queue-item').repeat(800) + '</ytmusic-player-queue>';
      manager.innerHTML = '<ytmusic-section-list-renderer>' +
        ({ carousel: carousel.repeat(80), list: list.repeat(64), playlist, queue })[type] +
        '</ytmusic-section-list-renderer>';
      window.dispatchEvent(new Event('yt-navigate-finish'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return layout.scrollHeight;
    }, { route, type });
    assert.equal(await panel.evaluate(el => el.getBoundingClientRect().bottom), 900);
    if (type === 'carousel') {
      const shelves = panel.locator('ytmusic-carousel-shelf-renderer');
      assert.equal(await shelves.count(), 80);
      assert.ok(await shelves.evaluateAll(nodes => nodes.every(node =>
        getComputedStyle(node).contentVisibility === 'visible' && node.getBoundingClientRect().height > 0)));
      const lastVisible = await panel.locator('ytmusic-carousel').first().evaluate(el => {
        el.scrollLeft = el.scrollWidth;
        return el.scrollLeft > 0 && el.lastElementChild.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1;
      });
      assert.ok(lastVisible);
    }
    if (type === 'list') {
      assert.equal(await panel.locator('[data-ytmd-list-height]').count(), 64);
      assert.equal(await panel.locator('h2').first().textContent(), 'Today');
    }
    if (type === 'playlist') {
      assert.equal(await panel.locator('[data-ytmd-list-height]').count(), 0);
      const tracks = panel.locator('ytmusic-responsive-list-item-renderer');
      assert.equal(initialHeight, 1500 * 76);
      // A load must not hide distant songs from search or keyboard navigation.
      await tracks.first().evaluate(el => el.parentElement.setAttribute('data-ytmd-loading-tracks', ''));
      assert.deepEqual(await tracks.last().evaluate(el => {
        const style = getComputedStyle(el);
        return [style.contentVisibility, style.containIntrinsicBlockSize, style.transform !== 'none'];
      }), ['auto', 'auto 68px', false]);
      await tracks.first().evaluate(el => el.parentElement.removeAttribute('data-ytmd-loading-tracks'));
      await page.waitForFunction(() => document.querySelector('ytmusic-responsive-list-item-renderer')?.hasAttribute('data-ytmd-near'));
      assert.ok(await tracks.first().evaluate(el => getComputedStyle(el).transform !== 'none'));
      assert.ok(await panel.locator('[data-ytmd-near]').count() < 32);
      await tracks.first().evaluate(el => {
        const added = el.cloneNode(true);
        added.removeAttribute('data-ytmd-near');
        added.id = 'inserted-track';
        el.before(added);
      });
      await page.waitForFunction(() => document.getElementById('inserted-track')?.hasAttribute('data-ytmd-near'));
      assert.equal(await page.evaluate(async () => {
        const el = document.getElementById('inserted-track');
        el.remove();
        await new Promise(resolve => requestAnimationFrame(resolve));
        return el.hasAttribute('data-ytmd-near');
      }), false);
      assert.deepEqual(await tracks.first().locator('button > span')
        .evaluateAll(els => els.map(el => getComputedStyle(el).willChange)), ['auto', 'auto']);
      assert.equal(await panel.locator('ytmusic-continuation-item-renderer')
        .evaluate(el => getComputedStyle(el).contentVisibility), 'visible');
    }
    await page.mouse.move(600, 450);
    assert.equal(await page.locator('#nav-bar-background').evaluate(el => getComputedStyle(el).backdropFilter), 'blur(20px)');
    await page.evaluate(() => {
      const frames = [];
      let id;
      const tick = t => { frames.push(t); id = requestAnimationFrame(tick); };
      id = requestAnimationFrame(tick);
      window.stopSamples = () => { cancelAnimationFrame(id); return frames; };
    });
    for (let i = 0; i < 32; i++) await page.mouse.wheel(0, 480);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop >= 15359);
    for (let i = 0; i < 32; i++) await page.mouse.wheel(0, -480);
    await page.waitForFunction(() => document.getElementById('layout').scrollTop <= 1);
    const frames = await page.evaluate(() => window.stopSamples());
    const gaps = frames.slice(1).map((t, i) => t - frames[i]).sort((a,b) => a-b);
    assert.ok(gaps.length);
    console.log('BROWSE_WHEEL', JSON.stringify({ route,
      fps: +(gaps.length * 1000 / (frames.at(-1) - frames[0])).toFixed(2),
      worstMs: +gaps.at(-1).toFixed(2), over17ms: gaps.filter(gap => gap > 17).length }));
    assert.equal(await panel.evaluate(el => el.scrollHeight), initialHeight);
    await page.waitForFunction(() => getComputedStyle(document.getElementById('nav-bar-background')).backdropFilter === 'blur(20px)');
    await panel.locator('button').last().click();
  }
  await page.evaluate(() => window.stopBrowse());
  assert.equal(await page.locator('html[data-ytmd-browse-scrolling]').count(), 0);
}
