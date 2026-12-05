import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { createToastDeadline, dismissNativeToast, toastHost, toastIsOpen, TOAST_TIMEOUT_MS } from '../toast-dismiss';

test('a toast expires after exactly 3 seconds, without resetting for unrelated mutations', () => {
  const jobs = new Map<number, () => void>();
  let id = 0;
  let count = 0;
  const deadline = createToastDeadline<string>(
    () => { count++; },
    (callback, delay) => {
      expect(delay).toBe(TOAST_TIMEOUT_MS);
      expect(delay).toBe(3000);
      jobs.set(++id, callback);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    (timer) => { jobs.delete(timer as unknown as number); },
  );
  deadline.update('toast', true, 'Enregistré dans la bibliothèque');
  deadline.update('toast', true, 'Enregistré dans la bibliothèque');
  expect(jobs.size).toBe(1);
  jobs.get(1)?.();
  expect(count).toBe(1);
  deadline.update('toast', true, 'Enregistré dans la bibliothèque');
  expect(id).toBe(1);
  deadline.update('toast', true, 'Supprimé de la bibliothèque');
  expect(id).toBe(2);
  deadline.update('toast', true, 'Supprimé de la bibliothèque', true);
  expect(id).toBe(3);
  deadline.update('toast', false, '');
  expect(jobs.has(3)).toBe(false);
  deadline.clear();
});

test('native dismissal does not click Afficher and chooses the actual toast host', () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<tp-yt-paper-toast opened><ytmusic-notification-action-renderer><button id="action">Afficher</button><button id="dismiss-button">Fermer</button></ytmusic-notification-action-renderer></tp-yt-paper-toast>';
  const host = doc.querySelector<HTMLElement>('tp-yt-paper-toast')!;
  expect(toastHost(doc.querySelector('#action')!)).toBe(host);
  expect(toastIsOpen(host)).toBe(true);
  let action = 0;
  let close = 0;
  doc.querySelector('#action')?.addEventListener('click', () => action++);
  doc.querySelector('#dismiss-button')?.addEventListener('click', () => close++);
  expect(dismissNativeToast(host)).toBe(true);
  expect(action).toBe(0);
  expect(close).toBe(1);
  host.removeAttribute('opened');
  expect(toastIsOpen(host)).toBe(false);
});

test('native close method takes precedence over a notification action', () => {
  const view = new Window();
  const doc = view.document as unknown as Document;
  const host = doc.createElement('tp-yt-paper-toast') as HTMLElement & { opened: boolean; close: () => void };
  doc.body.append(host);
  host.opened = true;
  let closed = 0;
  host.close = () => { closed++; host.opened = false; };
  expect(toastIsOpen(host)).toBe(true);
  expect(dismissNativeToast(host)).toBe(true);
  expect(closed).toBe(1);
  expect(toastIsOpen(host)).toBe(false);
});
