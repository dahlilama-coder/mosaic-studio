const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mosaicDesktop', {
  onSaved: cb => ipcRenderer.on('saved', (_e, info) => cb(info)),
  showFile: p => ipcRenderer.send('show-file', p)
});
