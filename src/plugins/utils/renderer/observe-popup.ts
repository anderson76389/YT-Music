// The popup host may be inserted after player readiness. Watch only
// immediate hosts for replacement, not every mutation in the song list.
export function observePopup(observer: MutationObserver) {
  let popup: Element | null = null;
  let app: Element | null = null;
  const sync = () => {
    const currentApp = document.querySelector('ytmusic-app');
    if (app !== currentApp) {
      app = currentApp;
      roots.disconnect();
      roots.observe(document.body, { childList: true });
      if (app) roots.observe(app, { childList: true });
    }
    const current = document.querySelector('ytmusic-popup-container');
    if (current === popup) return;
    popup = current;
    observer.disconnect();
    if (popup) observer.observe(popup, { childList: true, subtree: true });
  };
  const roots = new MutationObserver(sync);
  roots.observe(document.body, { childList: true });
  sync();
  window.addEventListener('pagehide', () => {
    roots.disconnect();
    observer.disconnect();
  }, { once: true });
}
