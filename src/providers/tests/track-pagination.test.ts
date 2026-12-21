import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { createTrackViewport, updateTrackGroup } from '../browse-performance';
import { nextTrackBatch, paceContinuations } from '../track-pagination';

function fixture(history = false) {
  const view = new Window({ url: history ? 'https://music.youtube.com/history' : 'https://music.youtube.com/playlist' });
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

test('Tab leaves the pending page active without forcing a synchronous flush', async () => {
  const { view, list, calls, load } = fixture();
  try {
    load();
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(true);
    view.document.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Tab' }));
    expect(calls).toHaveLength(1);
    await view.happyDOM.waitUntilComplete();
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
  } finally { await view.happyDOM.close(); }
});

test('short history shelves pace their first continuation and give reverse scrolling a frame', async () => {
  const { view, list, calls, load } = fixture(true);
  try {
    let time = 0;
    Object.defineProperty(view, 'performance', { value: { now: () => time } });
    load();
    const paint = () => new Promise<void>(resolve => view.requestAnimationFrame(() => resolve()));
    const main = list.parentElement!;
    Object.defineProperty(main, 'scrollTop', { value: 200, writable: true });
    main.dispatchEvent(new view.Event('scroll') as unknown as Event);
    await paint();
    expect(calls).toHaveLength(1);
    time = 16;
    main.scrollTop = 100;
    main.dispatchEvent(new view.Event('scroll') as unknown as Event);
    await paint();
    expect(calls).toHaveLength(1);
    time = 110;
    await paint();
    expect(calls).toHaveLength(2);
    await view.happyDOM.waitUntilComplete();
    expect(calls.length).toBeLessThan(25);
    expect(Math.max(...calls.map(c => c.count))).toBeLessThanOrEqual(4);
    expect(calls.reduce((sum, c) => sum + c.count, 0)).toBe(60);
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
  } finally { await view.happyDOM.close(); }
});

test('a short history continuation yields instead of stamping a whole day at once', async () => {
  for (const history of [true, false]) {
    const { view, change, calls, load } = fixture(history);
    try {
      change.object.splice(1, 48);
      change.addedCount = 12;
      load();
      expect(calls[0].count).toBe(history ? 1 : 12);
      await view.happyDOM.waitUntilComplete();
      expect(calls.reduce((sum, c) => sum + c.count, 0)).toBe(12);
      expect(calls.filter(c => c.events)).toEqual([calls.at(-1)]);
    } finally { await view.happyDOM.close(); }
  }
});

test('history backs off after a delayed paint and ramps up only on cheap frames', async () => {
  const { view, calls, load } = fixture(true);
  try {
    let time = 0;
    Object.defineProperty(view, 'performance', { value: { now: () => time } });
    const paint = async (ms: number) => {
      time += ms;
      await new Promise<void>(resolve => view.requestAnimationFrame(() => resolve()));
    };
    load();
    for (let i = 0; i < 4; i++) await paint(16);
    expect(calls.map(c => c.count)).toEqual([1, 1, 1, 2]);
    await paint(33);
    expect(calls.at(-1)?.count).toBe(1);
    await paint(16);
    expect(calls.at(-1)?.count).toBe(1);
    await paint(16);
    expect(calls.at(-1)?.count).toBe(2);
    await view.happyDOM.waitUntilComplete();
    expect(calls.reduce((sum, c) => sum + c.count, 0)).toBe(60);
  } finally { await view.happyDOM.close(); }
});

test('a same-array removal during pagination keeps the native DOM in order', async () => {
  const view = new Window();
  try {
    const doc = view.document as unknown as Document;
    Object.defineProperty(doc, 'hidden', { value: false });
    const host = doc.createElement('ytmusic-playlist-shelf-renderer');
    const list = doc.createElement('div');
    host.append(list);
    doc.body.append(host);
    const track = 'ytmusic-responsive-list-item-renderer';
    const more = 'ytmusic-continuation-item-renderer';
    const rows = Array.from({ length: 76 }, (_, id) => ({ musicResponsiveListItemRenderer: { id } }));
    const marker = { continuationItemRenderer: {} };
    type Item = typeof rows[number] | typeof marker;
    type Delta = { index: number; addedCount: number; object: Item[]; removed: Item[] };
    const contents: Item[] = [rows[0], marker];
    const make = (item: Item) => {
      if ('continuationItemRenderer' in item) return doc.createElement(more);
      const el = doc.createElement(track);
      el.textContent = String(item.musicResponsiveListItemRenderer.id);
      return el;
    };
    list.append(...contents.map(make));
    const config = { events: true };
    const finished: number[] = [];
    const controller = {
      data: { contents },
      getStampContainer_: () => list,
      stampDom: { 'data.contents': config },
      stampDomArraySplices_(_path: string, _key: string, changes: { indexSplices: Delta[] }) {
        for (const { index, removed, addedCount, object } of changes.indexSplices) {
          for (const _ of removed) list.children[index].remove();
          const anchor = list.children.item(index);
          for (const item of object.slice(index, index + addedCount)) list.insertBefore(make(item), anchor);
        }
        if (config.events) finished.push(list.childElementCount);
      },
    };
    Object.assign(host, { polymerController: controller });
    paceContinuations(list);
    const edit = (index: number, removeCount: number, ...items: Item[]) => {
      const removed = contents.splice(index, removeCount, ...items);
      controller.stampDomArraySplices_('data.contents', 'contents', {
        indexSplices: [{ index, addedCount: items.length, removed, object: contents }],
      });
    };
    edit(1, 1, ...rows.slice(1), marker);
    expect(list.childElementCount).toBeLessThan(contents.length);
    edit(50, 1);
    edit(2, 2, rows[3], rows[2]);
    await view.happyDOM.waitUntilComplete();
    expect(finished).toEqual([77, 76, 76]);
    expect(Array.from(list.children, el => el.textContent)).toEqual(contents.map(item => make(item).textContent));
    expect(list.lastElementChild?.localName).toBe(more);
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
  } finally { await view.happyDOM.close(); }
});

test('a whole-list keyboard command can reach the last result during a pending append', async () => {
  const { view, list, calls, load } = fixture();
  try {
    load();
    view.document.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'End', ctrlKey: true }));
    expect(calls.reduce((sum, c) => sum + c.count, 0)).toBe(60);
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
    await view.happyDOM.waitUntilComplete();
    expect(calls.filter(c => c.events)).toHaveLength(1);
  } finally { await view.happyDOM.close(); }
});

test('a replaced container cannot receive the old page even when its data is reused', async () => {
  const { view, list, c, calls, load } = fixture();
  try {
    load();
    const next = list.cloneNode(true) as Element;
    next.removeAttribute('data-ytmd-loading-tracks');
    list.replaceWith(next);
    c.getStampContainer_ = () => next;
    paceContinuations(next);
    await view.happyDOM.waitUntilComplete();
    expect(calls).toHaveLength(1);
    expect(list.hasAttribute('data-ytmd-loading-tracks')).toBe(false);
    load();
    expect(next.hasAttribute('data-ytmd-loading-tracks')).toBe(true);
    await view.happyDOM.waitUntilComplete();
    expect(calls.filter(c => c.events)).toHaveLength(1);
  } finally { await view.happyDOM.close(); }
});

test('End in the search field and scrolling the queue do not flush a playlist', async () => {
  const { view, calls, load } = fixture();
  try {
    const input = view.document.createElement('input');
    const queue = view.document.createElement('ytmusic-player-queue');
    view.document.body.append(input, queue);
    load();
    input.dispatchEvent(new view.KeyboardEvent('keydown', { bubbles: true, key: 'End' }));
    queue.dispatchEvent(new view.Event('scroll'));
    expect(calls).toHaveLength(1);
    view.document.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    expect(calls.filter(c => c.events)).toHaveLength(1);
  } finally { await view.happyDOM.close(); }
});

test('a short history day only groups its tracks after the last batch', async () => {
  const view = new Window();
  try {
    const doc = view.document as unknown as Document;
    const list = doc.createElement('div');
    list.innerHTML = '<ytmusic-responsive-list-item-renderer></ytmusic-responsive-list-item-renderer>'.repeat(12);
    const group = 'data-ytmd-history-height';
    list.setAttribute('data-ytmd-loading-tracks', '');
    updateTrackGroup(list, group);
    expect(list.hasAttribute(group)).toBe(false);
    list.removeAttribute('data-ytmd-loading-tracks');
    updateTrackGroup(list, group);
    expect(list.getAttribute(group)).toBe('672');
  } finally { await view.happyDOM.close(); }
});

test('batch sizing includes style and layout after the native call and never stalls', () => {
  expect(nextTrackBatch(2, 15.6)).toBe(3);
  expect(nextTrackBatch(4, 8)).toBe(4);
  expect(nextTrackBatch(2, 33)).toBe(2);
  expect(nextTrackBatch(3, 79)).toBe(2);
  expect(nextTrackBatch(2, 200)).toBe(2);
});

test('continuous scrolling yields to input but cannot starve the next page', async () => {
  const { view, list, calls, load } = fixture();
  try {
    let time = 0;
    Object.defineProperty(view, 'performance', { value: { now: () => time } });
    const main = list.parentElement!;
    Object.defineProperty(main, 'scrollTop', { value: 500, writable: true });
    const scroll = async (delta: number) => {
      time += 16;
      main.scrollTop += delta;
      main.dispatchEvent(new view.Event('scroll') as unknown as Event);
      await new Promise<void>(resolve => view.requestAnimationFrame(() => resolve()));
    };
    load();
    await scroll(20);
    await scroll(20);
    expect(calls.map(c => c.count)).toEqual([1, 1]);
    for (let i = 0; i < 14; i++) await scroll(-10);
    expect(calls).toHaveLength(2);
    await scroll(-10);
    expect(calls.map(c => c.count)).toEqual([1, 1, 1]);
    time += 100;
    await view.happyDOM.waitUntilComplete();
    expect(calls.reduce((n, c) => n + c.count, 0)).toBe(60);
    expect(calls.filter(c => c.events)).toHaveLength(1);
  } finally { await view.happyDOM.close(); }
});
