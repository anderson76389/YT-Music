import { expect, test } from '@playwright/test';
import { Window } from 'happy-dom';

import { updateTrackGroup } from '../browse-performance';
import { optimizeTrackRendering } from '../track-rendering';

function fixture(padding = false) {
  const view = new Window();
  const doc = view.document as unknown as Document;
  const list = doc.createElement('div');
  class Controller {
    reads = 0;
    getMenu() { return this; }
    prescans = 0;
    onPrescanVisible() { this.prescans++; }
    computeHasThumbnailOverlay(data: { overlay?: unknown; flexColumns?: unknown[] }, ready: boolean) {
      return !!data.overlay && ready;
    }
    computeShouldAddPaddingToMenu(data: { badges?: unknown[]; flexColumns?: unknown[] }) {
      this.getMenu().reads++;
      return padding || !!data.badges?.length;
    }
  }
  const row = Object.assign(doc.createElement('ytmusic-responsive-list-item-renderer'), {
    polymerController: new Controller(),
  });
  list.append(row);
  return { list, row, Controller };
}

test('pagination verifies the native padding rule and skips repeated layout for unbadged songs', () => {
  const { list, row, Controller } = fixture();
  updateTrackGroup(list, 'data-ytmd-history-height');
  const data = { flexColumns: [{}] };
  expect(row.polymerController.computeShouldAddPaddingToMenu(data)).toBe(false);
  expect(row.polymerController.reads).toBe(1);
  const descriptor = () => Object.getOwnPropertyDescriptor(Controller.prototype, 'computeShouldAddPaddingToMenu');
  const wrapped = descriptor();
  updateTrackGroup(list, 'data-ytmd-list-height');
  expect(descriptor()).toEqual(wrapped);
  const next = new Controller();
  for (let i = 0; i < 100; i++) next.computeShouldAddPaddingToMenu(data);
  expect(next.computeShouldAddPaddingToMenu({ ...data, badges: [] })).toBe(false);
  expect(next.reads).toBe(0);
  expect(next.computeShouldAddPaddingToMenu({ ...data, badges: [{}] })).toBe(true);
  expect(next.computeShouldAddPaddingToMenu({})).toBe(false);
  expect(next.reads).toBe(2);
});

test('different menu semantics and immutable controllers retain native behavior', () => {
  const { row } = fixture(true);
  optimizeTrackRendering(row);
  for (let i = 0; i < 3; i++) {
    expect(row.polymerController.computeShouldAddPaddingToMenu({ flexColumns: [{}] })).toBe(true);
  }
  expect(row.polymerController.reads).toBe(3);
  const other = fixture();
  Object.freeze(other.Controller.prototype);
  optimizeTrackRendering(other.row);
  for (let i = 0; i < 2; i++) other.row.polymerController.computeShouldAddPaddingToMenu({ flexColumns: [{}] });
  expect(other.row.polymerController.reads).toBe(2);
});

test('prepares only native track overlays without reporting a view or mutating the data', () => {
  const { row } = fixture();
  optimizeTrackRendering(row);
  const controller = row.polymerController;
  const data = Object.freeze({ flexColumns: [{}], overlay: {} });
  expect(controller.computeHasThumbnailOverlay(data, false)).toBe(true);
  expect(controller.computeHasThumbnailOverlay(data, true)).toBe(true);
  expect(controller.computeHasThumbnailOverlay({ flexColumns: [] }, false)).toBe(false);
  expect(controller.computeHasThumbnailOverlay({ overlay: {} }, false)).toBe(false);
  expect(controller.prescans).toBe(0);
});
