import { isHistoryPath } from './sidebar-polish';

// Opt-in Windows test build only. Never read names, URLs or account data.
// Observe row additions, including whole days inserted as populated shelves.
export function installHistoryProbe() {
  let stop: (() => void) | undefined;
  let panel: HTMLButtonElement | undefined;
  const row = 'ytmusic-responsive-list-item-renderer';
  document.addEventListener('keydown', event => {
    if (event.key !== 'F8' || !event.ctrlKey || !event.shiftKey || event.repeat ||
        !isHistoryPath(location.pathname)) return;
    event.preventDefault();
    if (stop) {
      stop();
      return;
    }
    const root = document.querySelector('ytmusic-browse-response:not([hidden])') ??
      document.querySelector('#browse-page:not([hidden])');
    if (!root) return;
    panel?.remove();
    const box = document.createElement('button');
    panel = box;
    box.type = 'button';
    box.style.cssText = 'position:fixed;top:80px;right:15px;z-index:2147483647;padding:12px;background:#191919;color:white;font:14px/1.5 sans-serif;border:1px solid #888;border-radius:8px;white-space:pre-line;text-align:left';
    box.textContent = 'Mesure en cours · Descends dans l’historique pendant 15 s';
    document.body.append(box);
    const before = root.querySelectorAll(row).length;
    const glass = () => {
      const bar = document.querySelector('#nav-bar-background');
      return document.body.classList.contains('transparent-background-color') && bar
        ? getComputedStyle(bar).backdropFilter : 'sans transparence';
    };
    const effect = glass();
    const gaps: number[] = [];
    const loading: number[] = [];
    let last = performance.now();
    const start = last;
    let pending = 0;
    let frame: number;
    let scrolls = 0;
    const scroll = (e: Event) => {
      if (e.target === document || (e.target instanceof Element && e.target.contains(root))) scrolls++;
    };
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.localName === row || node.localName === 'ytmusic-shelf-renderer' ||
              node.localName === 'ytmusic-playlist-shelf-renderer' ||
              (node.childElementCount && node.querySelector(row))) {
            // Include the interval covering the insert and the next paint.
            pending = 2;
            return;
          }
        }
      }
    });
    const describe = (values: number[]) => {
      if (!values.length) return 'aucun échantillon';
      const total = values.reduce((a, b) => a + b, 0);
      return (1000 * values.length / total).toFixed(1) + ' FPS · max ' +
        Math.max(...values).toFixed(1) + ' ms · ' + values.filter(ms => ms > 20).length +
        '/' + values.length + ' au-delà de 20 ms';
    };
    const cancel = () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('visibilitychange', cancel);
      window.removeEventListener('yt-navigate-finish', cancel);
      stop = undefined;
      box.remove();
    };
    const finish = () => {
      cancel();
      if (!root.isConnected || !isHistoryPath(location.pathname)) return;
      const after = root.querySelectorAll(row).length;
      const endEffect = glass();
      const label = effect === endEffect ? effect : effect + ' → ' + endEffect;
      box.textContent = [
        'Historique · ' + before + ' → ' + after + ' titres · ' + scrolls + ' défilements · ' + label,
        'Total · ' + describe(gaps),
        'Ajouts · ' + describe(loading),
        !scrolls || !before || after <= before || !loading.length
          ? 'Test incomplet · Recommence près du bas de la liste'
          : 'Cliquer pour fermer',
      ].join('\n');
      document.body.append(box);
      box.onclick = () => box.remove();
    };
    const tick = (time: number) => {
      if (!root.isConnected || !isHistoryPath(location.pathname)) return cancel();
      if (time > last) {
        gaps.push(time - last);
        if (pending) {
          loading.push(time - last);
          pending--;
        }
        last = time;
      }
      if (time - start >= 15000) finish();
      else frame = requestAnimationFrame(tick);
    };
    stop = finish;
    box.onclick = finish;
    observer.observe(root, { subtree: true, childList: true });
    document.addEventListener('scroll', scroll, { capture: true, passive: true });
    document.addEventListener('visibilitychange', cancel);
    window.addEventListener('yt-navigate-finish', cancel);
    frame = requestAnimationFrame(tick);
  });
}
