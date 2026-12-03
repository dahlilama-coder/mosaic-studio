// Mosaic Studio desktop shell.
const { app, BrowserWindow, shell, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

if (!app.requestSingleInstanceLock()) app.quit();

let win;

// Exports are saved straight into Downloads\Mosaic Studio, never overwriting older files.
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600,
    title: 'Mosaic Studio', backgroundColor: '#1d1b2c', show: false,
    icon: path.join(__dirname, 'app', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });

  // Links to websites open in the normal browser; the app never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });

  win.webContents.session.on('will-download', (_e, item) => {
    const dir = path.join(app.getPath('downloads'), 'Mosaic Studio');
    fs.mkdirSync(dir, { recursive: true });
    const target = uniquePath(dir, item.getFilename());
    item.setSavePath(target);
    item.once('done', (_ev, state) => {
      if (win && !win.isDestroyed()) win.webContents.send('saved', { ok: state === 'completed', path: target });
    });
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

ipcMain.on('show-file', (_e, p) => { if (typeof p === 'string' && p.startsWith(path.join(app.getPath('downloads'), 'Mosaic Studio'))) shell.showItemInFolder(p); });

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit' }] },
  { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'reload' }, { role: 'toggleDevTools' }] },
  { label: 'Help', submenu: [{ label: 'Open exports folder', click: () => { const d = path.join(app.getPath('downloads'), 'Mosaic Studio'); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } }] }
]));

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
