const menus = [
  'ytmusic-multi-page-menu-renderer', 'yt-multi-page-menu-renderer',
  'ytd-multi-page-menu-renderer', 'ytmusic-account-menu-renderer',
  'ytmusic-account-menu', 'yt-multi-page-menu-section-renderer',
  'ytmusic-multi-page-menu-section-renderer', 'ytd-multi-page-menu-section-renderer',
].join(',');

const entries = [
  'yt-compact-link-renderer', 'ytmusic-compact-link-renderer', 'ytd-compact-link-renderer',
  'ytmusic-menu-navigation-item-renderer', 'ytmusic-menu-service-item-renderer',
  'tp-yt-paper-item', 'a', 'button', '[role="menuitem"]', '[role="option"]',
].join(',');

const excluded = new Set([
  'obtenir music premium', 'obtenir youtube music premium', 'obtenir youtube premium',
  'get music premium', 'get youtube music premium', 'get youtube premium',
  "conditions d'utilisation et confidentialité", "conditions d'utilisation et règles de confidentialité",
  "conditions d'utilisation et politique de confidentialité", 'confidentialité',
  'terms & privacy policy', 'terms and privacy policy', 'terms & privacy', 'privacy policy',
  'aide', 'help', 'envoyer des commentaires', 'send feedback',
]);

function blocked(value: string): boolean {
  const label = value.trim().replace(/\s+/g, ' ').replace(/[’‘]/g, "'").toLowerCase();
  return excluded.has(label) || /^conditions d'utilisation et confid[a-zé]*(?:…|\.\.\.)$/.test(label);
}

const marker = 'data-ytmd-account-hidden';

export function filterAccountMenu(menu: Element): void {
  for (const row of menu.querySelectorAll<HTMLElement>(entries)) {
    if (row.parentElement?.closest(entries)?.closest(menus)) continue;
    const label = row.querySelector('#label, #title, yt-formatted-string, yt-attributed-string');
    const hide = [label?.textContent, row.getAttribute('aria-label'), row.textContent]
      .some((value) => value && blocked(value));
    if (hide && !row.hasAttribute(marker)) {
      row.setAttribute(marker, '');
      row.style.setProperty('display', 'none', 'important');
    } else if (!hide && row.hasAttribute(marker)) {
      row.removeAttribute(marker);
      row.style.removeProperty('display');
    }
  }
}

// Watch only the account popup for text changes. A detached popup and its
// observer can be collected together, and a reused popup keeps its observer.
const watched = new WeakSet<Element>();

export function discoverAccountMenus(root: Element): void {
  const attach = (menu: Element) => {
    if (watched.has(menu)) return;
    watched.add(menu);
    filterAccountMenu(menu);
    const observer = new MutationObserver(() => filterAccountMenu(menu));
    observer.observe(menu, {
      childList: true, subtree: true, characterData: true, attributeFilter: ['aria-label'],
    });
  };
  if (root.matches(menus)) attach(root);
  else if (root.childElementCount) {
    for (const menu of root.querySelectorAll(menus)) {
      if (!menu.parentElement?.closest(menus)) attach(menu);
    }
  }
}

export const accountMenuSelector = menus;
