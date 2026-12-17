import { expect, test } from '@playwright/test';

import { createPluginMenuEntries } from '../plugin-menu-access';

import type { MenuItemConstructorOptions } from 'electron';

test('cliquer sur Mode ambiant ou transparent affiche une véritable case à cocher', () => {
  for (const name of ['Mode ambiant', 'Mode transparent']) {
    const toggle: MenuItemConstructorOptions = {
      label: name,
      type: 'checkbox',
      checked: false,
      click: () => {},
    };

    const disabled = createPluginMenuEntries(
      toggle,
      [{ label: 'Opacité', submenu: [{ label: '50 %', type: 'radio' }] }],
      false,
      name,
    );
    expect(disabled).toHaveLength(1);
    expect(disabled[0]).toBe(toggle);
    expect(disabled[0].type).toBe('checkbox');
    expect(typeof disabled[0].click).toBe('function');

    const options: MenuItemConstructorOptions[] = [
      { label: 'Opacité', submenu: [{ label: '50 %', type: 'radio' }] },
    ];
    const enabled = createPluginMenuEntries(toggle, options, true, name);
    expect(enabled).toHaveLength(1);
    expect(enabled[0].label).toBe(name);
    expect(enabled[0].submenu).toEqual([
      { ...toggle, label: 'Activé' }, { type: 'separator' }, ...options,
    ]);
  }
});

test('un plugin sans réglages ne crée jamais de doublon', () => {
  const toggle: MenuItemConstructorOptions = {
    label: 'Anti-Pause & Purge Totale',
    type: 'checkbox',
    checked: true,
  };
  expect(
    createPluginMenuEntries(toggle, undefined, true, 'Anti-Pause'),
  ).toEqual([toggle]);
});

test('the inline switch and nested controls keep distinct Electron paths', async () => {
  const { snapshotMenu, getMenuItemByPath } = await import('../../plugins/in-app-menu/menu-snapshot');
  const toggle = { id: 'ytmd-plugin:transparent-player', type: 'checkbox', checked: true };
  const setting = { label: 'Opacité', type: 'normal' };
  const native = { items: [{
    label: 'Lecteur transparent', type: 'submenu', id: 'ytmd-settings:' + toggle.id,
    submenu: { items: [toggle, { type: 'separator' }, setting] },
  }] } as unknown as Parameters<typeof snapshotMenu>[0];
  const rows = snapshotMenu(native).items;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ label: 'Lecteur transparent', checked: true, id: toggle.id });
  expect(getMenuItemByPath(native, rows[0].ytmdPath)).toBe(toggle);
  expect(rows[0].submenu?.items).toHaveLength(1);
  expect(getMenuItemByPath(native, rows[0].submenu!.items[0].ytmdPath)).toBe(setting);
});
