const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mosaicDesktop', {
  onSaved: cb => ipcRenderer.on('saved', (_e, info) => cb(info)),
  showFile: p => ipcRenderer.send('show-file', p),
  // Prints a self-contained HTML page through the system print dialog, at an exact page size in millimetres.
  printHTML: (html, opts) => ipcRenderer.invoke('print-html', html, opts),
  // Mosaic Label
  user: ipcRenderer.sendSync('label:user') || '',
  pickFile: kind => ipcRenderer.invoke('label:pick-file', kind),
  pickFolder: () => ipcRenderer.invoke('label:pick-folder'),
  readFile: p => ipcRenderer.invoke('label:read-file', p),
  readImage: (name, folder) => ipcRenderer.invoke('label:read-image', name, folder),
  dbQuery: (conn, query) => ipcRenderer.invoke('label:db-query', conn, query),
  dbTables: conn => ipcRenderer.invoke('label:db-tables', conn),
  encrypt: s => ipcRenderer.invoke('label:encrypt', s),
  decrypt: s => ipcRenderer.invoke('label:decrypt', s),
  printers: () => ipcRenderer.invoke('label:printers'),
  rawPrint: job => ipcRenderer.invoke('label:raw-print', job),
  printerQuery: q => ipcRenderer.invoke('label:printer-query', q),
  counterNext: (file, key, start, count) => ipcRenderer.invoke('label:counter-next', file, key, start, count),
  logAppend: (entry, logPath) => ipcRenderer.invoke('label:log-append', entry, logPath),
  logRead: logPath => ipcRenderer.invoke('label:log-read', logPath),
  listLabels: folder => ipcRenderer.invoke('label:list-labels', folder),
  readLabel: (p, head) => ipcRenderer.invoke('label:read-label', p, head)
});
