const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mosaicDesktop', {
  onSaved: cb => ipcRenderer.on('saved', (_e, info) => cb(info)),
  showFile: p => ipcRenderer.send('show-file', p),
  // Prints a self-contained HTML page through the system print dialog, at an exact page size in millimetres.
  printHTML: (html, opts) => ipcRenderer.invoke('print-html', html, opts)
});
