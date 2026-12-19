import { BROWSE_CONTENT } from './relevant-mutations';

const TOAST = 'tp-yt-paper-toast, yt-paper-toast, ytmusic-toast, yt-toast';
const NOTIFICATION = 'ytmusic-notification-action-renderer, yt-notification-action-renderer';
const SELECTOR = TOAST + ', ' + NOTIFICATION;
export const TOAST_TIMEOUT_MS = 3000;

export function toastHost(element: Element): HTMLElement | null {
  return (element.closest(TOAST) ?? element.closest(NOTIFICATION)) as HTMLElement | null;
}

type NativeToast = HTMLElement & { opened?: boolean; close?: () => void; hide?: () => void };

export function toastIsOpen(toast: NativeToast): boolean {
  if (!toast.isConnected || toast.hidden || toast.getAttribute('aria-hidden') === 'true') return false;
  if (typeof toast.opened === 'boolean') return toast.opened;
  if (toast.hasAttribute('opened') || toast.classList.contains('paper-toast-open') ||
      toast.getAttribute('aria-hidden') === 'false') return true;
  if (toast.matches('tp-yt-paper-toast, yt-paper-toast')) return false;
  const style = toast.ownerDocument.defaultView?.getComputedStyle(toast);
  return !!toast.getClientRects().length && style?.display !== 'none' &&
    (style?.visibility !== 'hidden' || toast.hasAttribute('data-ytmd-toast-dismissed'));
}

export function dismissNativeToast(toast: NativeToast): boolean {
  // Prefer the native close method. Never click the action (Afficher/Annuler).
  if (typeof toast.close === 'function') { toast.close(); return true; }
  if (typeof toast.hide === 'function') { toast.hide(); return true; }
  const close = toast.querySelector<HTMLElement>('#dismiss-button, #close-button, #dismiss, #close, [aria-label="Fermer"], [aria-label="Close"], [aria-label="Ignorer"], [aria-label="Dismiss"]');
  if (close) { close.click(); return true; }
  return false;
}

/** One deadline per displayed notification. Ordinary DOM changes do not
 * postpone it. New text or a new native open starts a fresh deadline. */
export function createToastDeadline<T>(
  dismiss: (item: T) => void,
  arm: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> = setTimeout,
  disarm: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout,
) {
  const deadlines = new Map<T, { text: string; timer?: ReturnType<typeof setTimeout> }>();
  const cancel = (item: T) => {
    const current = deadlines.get(item);
    if (current?.timer !== undefined) disarm(current.timer);
    deadlines.delete(item);
  };
  return {
    update(item: T, visible: boolean, text: string, reopened = false) {
      if (!visible || !text.trim()) { cancel(item); return; }
      if (!reopened && deadlines.get(item)?.text === text) return;
      cancel(item);
      const record: { text: string; timer?: ReturnType<typeof setTimeout> } = { text };
      deadlines.set(item, record);
      record.timer = arm(() => {
        if (deadlines.get(item) !== record) return;
        record.timer = undefined;
        dismiss(item);
      }, TOAST_TIMEOUT_MS);
    },
    cancel,
    clear() { for (const item of deadlines.keys()) cancel(item); },
  };
}

export function setupToastDismiss(doc: Document = document): () => void {
  const observed = new Map<HTMLElement, MutationObserver>();
  const deadline = createToastDeadline<HTMLElement>((toast) => {
    if (!toastIsOpen(toast)) return;
    if (!dismissNativeToast(toast)) {
      // Only a notification host, never a dialog or a native action.
      toast.setAttribute('data-ytmd-toast-dismissed', '');
    }
  });
  const signatures = new WeakMap<HTMLElement, string>();
  const sync = (toast: HTMLElement, reopened = false) => {
    const open = toastIsOpen(toast);
    const text = toast.textContent?.trim() ?? '';
    if (!open || reopened || signatures.get(toast) !== text) {
      toast.removeAttribute('data-ytmd-toast-dismissed');
    }
    signatures.set(toast, text);
    deadline.update(toast, open, text, reopened);
  };
  const register = (element: Element) => {
    const toast = toastHost(element);
    if (!toast || observed.has(toast)) return;
    const observer = new MutationObserver(() => sync(toast));
    observer.observe(toast, {
      attributes: true,
      attributeFilter: ['opened', 'hidden', 'aria-hidden', 'class', 'style'],
      childList: true, characterData: true, subtree: true,
    });
    observed.set(toast, observer);
    sync(toast);
  };
  const collect = (element: Element) => {
    if (element.matches(BROWSE_CONTENT)) return;
    if (element.matches(SELECTOR)) register(element);
    if (element.childElementCount) element.querySelectorAll(SELECTOR).forEach(register);
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (!record.addedNodes.length) continue;
      if (record.target.nodeType === 1 && (record.target as Element).closest(BROWSE_CONTENT)) continue;
      for (const node of record.addedNodes) if (node.nodeType === 1) collect(node as Element);
    }
    if (records.some((record) => record.removedNodes.length > 0)) {
      for (const [toast, watcher] of observed) {
        if (!toast.isConnected) { watcher.disconnect(); deadline.cancel(toast); observed.delete(toast); }
      }
    }
  });
  const onOpened = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    // Ignore overlay-open events emitted by nested buttons/dialogs.
    if (!event.target.matches(SELECTOR)) return;
    const toast = toastHost(event.target);
    if (toast) { register(toast); sync(toast, true); }
  };
  const onClosed = (event: Event) => {
    if (!(event.target instanceof Element) || !event.target.matches(SELECTOR)) return;
    const toast = toastHost(event.target);
    if (toast) { deadline.cancel(toast); toast.removeAttribute('data-ytmd-toast-dismissed'); }
  };
  collect(doc.documentElement);
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  doc.addEventListener('iron-overlay-opened', onOpened, true);
  doc.addEventListener('iron-overlay-closed', onClosed, true);
  return () => {
    observer.disconnect();
    for (const [toast, watcher] of observed) { watcher.disconnect(); toast.removeAttribute('data-ytmd-toast-dismissed'); }
    observed.clear();
    deadline.clear();
    doc.removeEventListener('iron-overlay-opened', onOpened, true);
    doc.removeEventListener('iron-overlay-closed', onClosed, true);
  };
}
