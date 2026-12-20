import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { createTrackViewport } from '../browse-performance';
import { paceContinuations } from '../track-pagination';

function fixture(history = false) {
  const view = new Window();
  const doc = view.document as unknown as Document;
  doc.body.innerHTML = '<ytmusic-playlist-shelf-renderer><div><div id="contents"><ytmusic-responsive-list-item-renderer></ytmusic-responsive-list-item-renderer><ytmusic-continuation-item-renderer></ytmusic-continuation-item-renderer></div></div></ytmusic-playlist-shelf-renderer>';
  Object.defineProperty(doc, 'hidden', { value: false });

  const list = doc.querySelector('#contents')!;
  const host = doc.body.firstElementChild!;
  const song = (i: number) => ({ musicResponsiveListItemRenderer: { i } });
  const marker = { continuationItemRenderer: {} };
  const tracks = Array.from({ length: 60 }, (_, i) => song(i));
  const contents = [...tracks, marker];
  const change = { object: contents, index: 1, removed: [marker], addedCount: 60 };
  const config = { events: true };
  const calls: { index: number; count: number; removed: number; events: boolean }[] = [];
  const c = {
    data: { contents },
    getStampContainer_: () => list,
    stampDom: { 'data.contents': config },
    stampDomArraySplices_(_path: string, _key: string, changes: { indexSplices: (typeof change)[] }) {
      for (const part of changes.indexSplices) {
        calls.push({ index: part.index, count: part.addedCount, removed: part.removed.length, events: config.events });
      }
    },
  };
  Object.assign(host, { polymerController: c });
  if (history) {
    const shelf = doc.createElement('ytmusic-shelf-renderer');
    Object.assign(shelf, { polymerController: c });
    shelf.append(list);
    host.replaceWith(shelf);
    createTrackViewport(doc).sync(list);
  } else {
    paceContinuations(list);
    paceContinuations(list);
  }
  const load = (delta = change) => c.stampDomArraySplices_('data.contents', 'contents', { indexSplices: [delta] });
  return { view, list, config, c, change, calls, load };
}

test('continuations keep order, remove the old marker once and emit only at completion', async () => {
  const { view, list, config, calls, load } = fixture();
  try {
    load();
    expect(calls).toHaveLength(1);
    expect(config.events).toBe(true);
    await view.happyDOM.waitUntilComplete();
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
    expect(calls.flatMap(c => Array.from({ length: c.count }, (_, i) => c.index + i))).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(calls.filter(c => c.removed)).toEqual([calls[0]]);
    expect(calls.filter(c => c.events)).toEqual([calls.at(-1)]);
    expect(config.events).toBe(true);
  } finally { await view.happyDOM.close(); }
});

test('a replaced dataset cancels pending appends before touching the new list', async () => {
  const { view, c, calls, load } = fixture();
  try {
    load();
    c.data.contents = [];
    await view.happyDOM.waitUntilComplete();
    expect(calls).toHaveLength(1);
    expect(calls[0].count).toBe(1);
  } finally { await view.happyDOM.close(); }
});

test('a native edit drains outstanding work before applying the edit', async () => {
  const { view, calls, change, load } = fixture();
  try {
    load();
    load({ ...change, index: 2, removed: [], addedCount: 0 });
    await view.happyDOM.waitUntilComplete();
    expect(calls.map(c => c.count)).toEqual([1, 59, 0]);
  } finally { await view.happyDOM.close(); }
});

test('mixed shelves and ordinary changes keep the native synchronous path', async () => {
  const { view, calls, change, load } = fixture();
  try {
    load({ ...change, removed: [] });
    change.object[8] = { continuationItemRenderer: {} };
    load();
    expect(calls.map(c => c.count)).toEqual([60, 60]);
  } finally { await view.happyDOM.close(); }
});

test('keyboard navigation releases offscreen rows immediately during loading', async () => {
  const { view, list, load } = fixture();
  try {
    load();
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(true);
    view.document.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Tab' }));
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
    await view.happyDOM.waitUntilComplete();
  } finally { await view.happyDOM.close(); }
});

test('short history shelves pace their first continuation and give reverse scrolling a frame', async () => {
  const { view, list, calls, load } = fixture(true);
  try {
    load();
    const paint = () => new Promise<void>(resolve => view.requestAnimationFrame(() => resolve()));
    const main = list.parentElement!;
    Object.defineProperty(main, 'scrollTop', { value: 200, writable: true });
    main.dispatchEvent(new view.Event('scroll') as unknown as Event);
    await paint();
    expect(calls).toHaveLength(1);
    main.scrollTop = 100;
    main.dispatchEvent(new view.Event('scroll') as unknown as Event);
    await paint();
    expect(calls).toHaveLength(1);
    await paint();
    expect(calls).toHaveLength(2);
    await view.happyDOM.waitUntilComplete();
    expect(calls).toHaveLength(60);
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
  } finally { await view.happyDOM.close(); }
});
