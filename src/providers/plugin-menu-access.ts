import type { MenuItemConstructorOptions } from 'electron';

// Electron cannot combine checkbox and submenu on a native row.
// Keep the switch first in the native submenu. The inline titlebar
// projects it onto the parent row while keeping the original IPC paths.
export function createPluginMenuEntries(
  toggle: MenuItemConstructorOptions,
  settings: MenuItemConstructorOptions[] | undefined,
  isEnabled: boolean,
  label: string,
): MenuItemConstructorOptions[] {
  if (!isEnabled || !settings?.length) return [toggle];

  return [{
    id: 'ytmd-settings:' + toggle.id,
    label,
    submenu: [{ ...toggle, label: 'Activé' }, { type: 'separator' }, ...settings],
  }];
}
