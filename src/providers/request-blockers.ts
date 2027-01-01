import { BlockingContext, type ElectronBlocker } from '@ghostery/adblocker-electron';

import type { Session } from 'electron';

// Electron accepts one IPC handler and one web request listener per event, and
// the library can neither register twice nor unregister on the enhanced
// session. Register a single context and let it consult the active blockers.
const blockers = new Map<string, ElectronBlocker>();
const sessions = new WeakSet<Session>();

type Result = { cancel?: boolean; redirectURL?: string; responseHeaders?: Record<string, string | string[]> };
type Listener = (details: never, callback: (result: Result) => void) => void;

/** First blocker that cancels or redirects wins. */
export async function resolveRequest(
  active: Iterable<{ onBeforeRequest: unknown }>,
  details: unknown,
): Promise<Result> {
  for (const blocker of active) {
    const result = await new Promise<Result>((resolve) => {
      (blocker.onBeforeRequest as Listener)(details as never, resolve);
    });
    if (result.cancel || result.redirectURL) return result;
  }
  return {};
}

const shared = {
  config: { loadCosmeticFilters: true, loadNetworkFilters: true },
  onBeforeRequest(details: unknown, callback: (result: Result) => void) {
    void resolveRequest([...blockers.values()], details)
      .catch(() => ({}))
      .then(callback);
  },
  onHeadersReceived(details: unknown, callback: (result: Result) => void) {
    let merged: Result = {};
    for (const blocker of blockers.values()) {
      (blocker.onHeadersReceived as unknown as Listener)(details as never, (result) => {
        merged = { ...merged, ...result };
      });
    }
    callback(merged);
  },
  async onInjectCosmeticFilters(...args: Parameters<ElectronBlocker['onInjectCosmeticFilters']>) {
    for (const blocker of blockers.values()) await blocker.onInjectCosmeticFilters(...args);
  },
  // One blocker opting out of page-wide rescans is enough to avoid them.
  async onIsMutationObserverEnabled(...args: Parameters<ElectronBlocker['onIsMutationObserverEnabled']>) {
    if (!blockers.size) return false;
    const answers = await Promise.all(
      [...blockers.values()].map((blocker) => blocker.onIsMutationObserverEnabled(...args)),
    );
    return answers.every(Boolean);
  },
};

export function enableRequestBlocker(session: Session, owner: string, blocker: ElectronBlocker): void {
  blockers.set(owner, blocker);
  if (sessions.has(session)) return;
  sessions.add(session);
  new BlockingContext(session, shared as unknown as ElectronBlocker).enable();
}

export function disableRequestBlocker(owner: string): void {
  blockers.delete(owner);
}

export function isRequestBlockerEnabled(owner: string): boolean {
  return blockers.has(owner);
}
