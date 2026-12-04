// Desktop shell shared by Mosaic Studio, Mosaic Photo and Mosaic Label. build.sh writes app/app.json with the app's name.
const { app, BrowserWindow, shell, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'app', 'app.json'), 'utf8'));
app.setName(CFG.name);
const exportsDir = () => path.join(app.getPath('downloads'), CFG.name);
if (CFG.name === 'Mosaic Label') require('./label-main'); // databases, linked files, raw printing, print log
// The signed-in Windows user (shown on labels as {{user}} and written to the print log). Every app answers, so the preload never waits.
ipcMain.on('label:user', e => { try { e.returnValue = os.userInfo().username; } catch { e.returnValue = ''; } });

if (!app.requestSingleInstanceLock()) app.quit();

let win;

// Exports are saved straight into Downloads\<app name>, never overwriting older files.
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600,
    title: CFG.name, backgroundColor: CFG.background, show: false,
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
    const dir = exportsDir();
    fs.mkdirSync(dir, { recursive: true });
    const target = uniquePath(dir, item.getFilename());
    item.setSavePath(target);
    item.once('done', (_ev, state) => {
      if (win && !win.isDestroyed()) win.webContents.send('saved', { ok: state === 'completed', path: target });
    });
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

// Printing: load the page in a hidden window and open the system print dialog at the exact page size.
ipcMain.handle('print-html', async (_e, html, opts = {}) => {
  if (typeof html !== 'string') return { ok: false, reason: 'nothing to print' };
  const file = path.join(os.tmpdir(), `mosaic-print-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(file, html);
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
  try {
    await pw.loadFile(file);
    const um = mm => Math.max(10000, Math.round(mm * 1000));
    return await new Promise(resolve => pw.webContents.print({
      silent: !!opts.silent, printBackground: true, margins: { marginType: 'none' },
      pageSize: { width: um(opts.widthMm || 210), height: um(opts.heightMm || 297) }
    }, (ok, reason) => resolve({ ok, reason })));
  } finally { pw.destroy(); fs.rm(file, () => {}); }
});

ipcMain.on('show-file', (_e, p) => { if (typeof p === 'string' && p.startsWith(exportsDir())) shell.showItemInFolder(p); });

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit' }] },
  { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'reload' }, { role: 'toggleDevTools' }] },
  { label: 'Help', submenu: [{ label: 'Open exports folder', click: () => { const d = exportsDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } }] }
]));

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
