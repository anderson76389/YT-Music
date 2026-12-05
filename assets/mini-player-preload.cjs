'use strict';

// A sandboxed Electron preload can require electron, but not another local
// bundle. Ship this small script verbatim, independent of the main preload.
const { contextBridge, ipcRenderer } = require('electron');
const commands = new Set(['close', 'previous', 'play', 'next']);

contextBridge.exposeInMainWorld('miniPlayer', {
  command(command) {
    if (!commands.has(command)) return;
    ipcRenderer.send('ytmd:mini-command', command);
  },
  onState(listener) {
    if (typeof listener !== 'function') return;
    ipcRenderer.on('ytmd:mini-state', (_event, state) => listener(state));
    ipcRenderer.send('ytmd:mini-command', 'ready');
  },
});
