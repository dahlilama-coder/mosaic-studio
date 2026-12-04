// Mosaic Label desktop features (loaded by main.js only for Mosaic Label):
// linked data files, pictures from disk, database queries, raw printing (network port 9100 or a Windows printer queue),
// the print log, and passwords kept encrypted for the current Windows user.
const { app, ipcMain, dialog, safeStorage, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { execFile } = require('child_process');

const winOf = e => BrowserWindow.fromWebContents(e.sender);
const fail = (reason) => ({ ok: false, reason: String(reason && reason.message || reason) });

// ---------------------------------------------------------------- files and folders
ipcMain.handle('label:pick-file', async (e, kind) => {
  const filters = kind === 'data' ? [{ name: 'Spreadsheets', extensions: ['xlsx', 'xlsm', 'csv', 'txt', 'tsv'] }]
    : kind === 'db' ? [{ name: 'Databases', extensions: ['sqlite', 'sqlite3', 'db', 'mdb', 'accdb'] }]
    : kind === 'log' ? [{ name: 'CSV', extensions: ['csv'] }] : [];
  const r = await dialog.showOpenDialog(winOf(e), { properties: ['openFile'], filters });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('label:pick-folder', async (e) => {
  const r = await dialog.showOpenDialog(winOf(e), { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('label:read-file', async (_e, p) => {
  try {
    if (typeof p !== 'string' || !/\.(xlsx|xlsm|csv|txt|tsv)$/i.test(p)) return fail('Only spreadsheet files (.xlsx, .csv, .txt) can be linked');
    const st = fs.statSync(p);
    if (st.size > 200 * 1024 * 1024) return fail('The file is too large');
    return { ok: true, name: path.basename(p), mtime: st.mtimeMs, bytes: fs.readFileSync(p) };
  } catch (err) { return fail(err.code === 'ENOENT' ? 'The file was not found: ' + p : err); }
});
// Print station: the .mlabel and BarTender .btw files in a folder (for example a shared folder of approved labels).
ipcMain.handle('label:list-labels', async (_e, folder) => {
  try {
    return { ok: true, files: fs.readdirSync(folder, { withFileTypes: true }).filter(d => d.isFile() && /\.(mlabel|btw)$/i.test(d.name))
      .map(d => { const p = path.join(folder, d.name); return { name: d.name, path: p, mtime: fs.statSync(p).mtimeMs }; }).sort((a, b) => a.name.localeCompare(b.name)) };
  } catch (err) { return fail(err.code === 'ENOENT' ? 'The folder was not found: ' + folder : err); }
});
// A .btw comes back as bytes; with head, only its first head bytes (enough for BarTender's preview picture).
ipcMain.handle('label:read-label', async (_e, p, head) => {
  try {
    p = String(p);
    if (/\.btw$/i.test(p)) {
      if (!(head > 0)) return { ok: true, bytes: fs.readFileSync(p) };
      const fd = fs.openSync(p, 'r');
      try { const b = Buffer.alloc(Math.min(Number(head), fs.fstatSync(fd).size)); fs.readSync(fd, b, 0, b.length, 0); return { ok: true, bytes: b }; } finally { fs.closeSync(fd); }
    }
    if (!/\.mlabel$/i.test(p)) return fail('Not a label file');
    return { ok: true, text: fs.readFileSync(p, 'utf8') };
  } catch (err) { return fail(err); }
});
const IMG = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.bmp': 'image/bmp', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
// A picture named by a data field: a full path, or a file name in the label's pictures folder.
ipcMain.handle('label:read-image', async (_e, name, folder) => {
  try {
    name = String(name || '').trim();
    let p = path.isAbsolute(name) ? name : path.join(String(folder || ''), name);
    if (!path.extname(p)) for (const ext of Object.keys(IMG)) if (fs.existsSync(p + ext)) { p += ext; break; }
    const mime = IMG[path.extname(p).toLowerCase()];
    if (!mime) return fail('not a picture file');
    if (!path.isAbsolute(p)) return fail('choose the pictures folder');
    if (!fs.existsSync(p)) return fail('not found');
    return { ok: true, url: `data:${mime};base64,` + fs.readFileSync(p).toString('base64') };
  } catch (err) { return fail(err); }
});

// ---------------------------------------------------------------- passwords: encrypted with the Windows user's key (DPAPI)
ipcMain.handle('label:encrypt', (_e, s) => safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(String(s)).toString('base64') : null);
ipcMain.handle('label:decrypt', (_e, s) => { try { return safeStorage.decryptString(Buffer.from(String(s), 'base64')); } catch { return null; } });

// ---------------------------------------------------------------- databases
const MAX_ROWS = 100000;
const pad = n => String(n).padStart(2, '0');
function cell(v) {
  if (v == null) return '';
  if (v instanceof Date) { if (isNaN(v)) return ''; const t = v.getHours() || v.getMinutes() || v.getSeconds(); return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` + (t ? ` ${pad(v.getHours())}:${pad(v.getMinutes())}` : ''); }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
const table = (columns, rows) => ({ ok: true, columns: columns.map(String), rows: rows.slice(0, MAX_ROWS).map(r => r.map(cell)), truncated: rows.length > MAX_ROWS });
let SQL = null;
async function sqlite() { if (!SQL) SQL = await require('sql.js')({ locateFile: f => path.join(path.dirname(require.resolve('sql.js')), f) }); return SQL; }
const accessReader = file => new (require('mdb-reader').default)(fs.readFileSync(file));

async function runQuery(c, query) {
  const driver = c.driver;
  if (driver === 'sqlite') {
    const S = await sqlite(), db = new S.Database(fs.readFileSync(c.file));
    try { const r = db.exec(query); if (!r.length) return table([], []); return table(r[r.length - 1].columns, r[r.length - 1].values); } finally { db.close(); }
  }
  if (driver === 'access') { // Access files are read directly: the "query" is a table name
    const reader = accessReader(c.file), names = reader.getTableNames();
    const name = names.find(n => n.toLowerCase() === String(query).trim().replace(/^\[|\]$/g, '').toLowerCase());
    if (!name) throw new Error(`No table named "${query}". Tables: ${names.join(', ')}`);
    const t = reader.getTable(name), cols = t.getColumnNames();
    return table(cols, t.getData().map(r => cols.map(k => r[k])));
  }
  if (driver === 'mysql') {
    const mysql = require('mysql2/promise');
    const con = await mysql.createConnection({ host: c.host || 'localhost', port: +c.port || 3306, user: c.user, password: c.password, database: c.database, connectTimeout: 15000, charset: 'utf8mb4', ssl: c.encrypt ? {} : undefined });
    try { const [rows, fields] = await con.query({ sql: query, rowsAsArray: true }); return table((fields || []).map(f => f.name), Array.isArray(rows) ? rows : []); } finally { await con.end(); }
  }
  if (driver === 'postgres') {
    const { Client } = require('pg');
    const cl = new Client({ host: c.host || 'localhost', port: +c.port || 5432, user: c.user, password: c.password, database: c.database, connectionTimeoutMillis: 15000, ssl: c.encrypt ? { rejectUnauthorized: !c.trust } : false });
    await cl.connect();
    try { const r = await cl.query({ text: query, rowMode: 'array' }); const last = Array.isArray(r) ? r[r.length - 1] : r; return table(last.fields.map(f => f.name), last.rows); } finally { await cl.end(); }
  }
  if (driver === 'mssql') {
    const sql = require('mssql');
    let server = c.host || 'localhost', instanceName;
    if (server.includes('\\')) [server, instanceName] = server.split('\\');
    const pool = await new sql.ConnectionPool({
      server, port: instanceName ? undefined : (+c.port || 1433), user: c.user, password: c.password, database: c.database,
      connectionTimeout: 15000, requestTimeout: 60000,
      options: { encrypt: !!c.encrypt, trustServerCertificate: !!c.trust, instanceName }
    }).connect();
    try {
      const r = await pool.request().query(query), rs = r.recordset || [];
      const cols = rs.columns ? Object.values(rs.columns).sort((a, b) => a.index - b.index).map(x => x.name) : Object.keys(rs[0] || {});
      return table(cols, rs.map(row => cols.map(k => row[k])));
    } finally { await pool.close(); }
  }
  throw new Error('Unknown database type');
}
async function listTables(c) {
  if (c.driver === 'access') return accessReader(c.file).getTableNames();
  const q = {
    sqlite: "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
    mysql: 'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME',
    postgres: "SELECT table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_name",
    mssql: "SELECT TABLE_SCHEMA + '.' + TABLE_NAME FROM INFORMATION_SCHEMA.TABLES ORDER BY TABLE_SCHEMA, TABLE_NAME"
  }[c.driver];
  if (!q) return [];
  return (await runQuery(c, q)).rows.map(r => r[0]);
}
ipcMain.handle('label:db-query', async (_e, c, query) => { try { return await runQuery(c || {}, String(query || '')); } catch (err) { return fail(err); } });
ipcMain.handle('label:db-tables', async (_e, c) => { try { return { ok: true, tables: await listTables(c || {}) }; } catch (err) { return fail(err); } });

// ---------------------------------------------------------------- raw printing (ZPL and other printer languages)
function sendNetwork(host, port, data) {
  return new Promise(resolve => {
    const s = net.createConnection({ host, port: +port || 9100 });
    let done = false; const end = r => { if (!done) { done = true; s.destroy(); resolve(r); } };
    s.setTimeout(15000, () => end(fail(`No answer from ${host}:${port || 9100}`)));
    s.on('error', err => end(fail(err.code === 'ECONNREFUSED' ? `The printer at ${host} refused the connection` : err)));
    s.on('connect', () => s.end(Buffer.from(data, 'latin1'), () => setTimeout(() => end({ ok: true }), 200)));
  });
}
// Asks a network ZPL printer a question (~HS host status, ~HI host identification) and returns the raw answer.
// Zebra printers answer on the same port 9100 connection, as <STX>…<ETX> strings.
function queryNetwork(host, port, cmd, expect, timeout) {
  return new Promise(resolve => {
    if (!host) return resolve(fail('No printer address'));
    const s = net.createConnection({ host, port: +port || 9100 });
    let buf = '', done = false;
    const end = r => { if (!done) { done = true; s.destroy(); resolve(r); } };
    const count = () => (buf.match(/\x03/g) || []).length;
    s.setTimeout(Math.min(+timeout || 3000, 15000), () => end(buf ? { ok: true, text: buf, partial: true } : fail(`No answer from ${host}:${port || 9100}`)));
    s.on('error', err => end(fail(err.code === 'ECONNREFUSED' ? `The printer at ${host} refused the connection` : err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH' ? `${host} cannot be reached on the network` : err)));
    s.on('data', d => { buf += d.toString('latin1'); if (count() >= (expect || 1)) end({ ok: true, text: buf }); });
    s.on('connect', () => s.write(Buffer.from(cmd, 'latin1')));
  });
}
ipcMain.handle('label:printer-query', async (_e, q) => {
  try {
    const cmd = String(q && q.cmd || '');
    if (!/^~H(S|I|QES)$/.test(cmd)) return fail('Unknown printer query');
    return await queryNetwork(String(q.host || '').trim(), q.port, cmd, cmd === '~HS' ? 3 : 1, q.timeout);
  } catch (err) { return fail(err); }
});
// Sends bytes straight to a Windows printer queue (as the RAW data type), bypassing the driver's rendering.
const RAW_PS = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class MosaicRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr h, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] data, int count, out int written);
  public static void Send(string printer, byte[] data, string doc) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Cannot open the printer '" + printer + "' (Windows error " + Marshal.GetLastWin32Error() + ")");
    try {
      if (StartDocPrinter(h, 1, new DOCINFO { pDocName = doc, pDataType = "RAW" }) == 0) throw new Exception("The printer did not accept the job (Windows error " + Marshal.GetLastWin32Error() + ")");
      try {
        StartPagePrinter(h); int written;
        if (!WritePrinter(h, data, data.Length, out written) || written != data.Length) throw new Exception("Sending to the printer failed (Windows error " + Marshal.GetLastWin32Error() + ")");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@
[MosaicRawPrinter]::Send($env:MOSAIC_PRINTER, [IO.File]::ReadAllBytes($env:MOSAIC_FILE), $env:MOSAIC_DOC)
`;
function sendWindows(printer, data, doc) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve(fail('Sending to a printer queue works in the Windows app only'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mosaic-raw-')), file = path.join(dir, 'job.prn'), ps = path.join(dir, 'send.ps1');
    fs.writeFileSync(file, Buffer.from(data, 'latin1')); fs.writeFileSync(ps, RAW_PS);
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps],
      { env: { ...process.env, MOSAIC_PRINTER: printer, MOSAIC_FILE: file, MOSAIC_DOC: doc || 'Mosaic Label' }, windowsHide: true, timeout: 60000 },
      (err, _out, stderr) => { fs.rm(dir, { recursive: true, force: true }, () => {}); resolve(err ? fail((stderr || err.message).split('\n').find(l => l.trim() && !/^At |^\+|CategoryInfo|FullyQualified/.test(l.trim())) || err.message) : { ok: true }); });
  });
}
ipcMain.handle('label:raw-print', async (_e, job) => {
  try {
    if (!job || typeof job.data !== 'string') return fail('nothing to send');
    if (job.target === 'network') return await sendNetwork(String(job.host || '').trim(), job.port, job.data);
    if (job.target === 'queue') return await sendWindows(String(job.printer || ''), job.data, job.doc);
    return fail('Choose a printer');
  } catch (err) { return fail(err); }
});
ipcMain.handle('label:printers', async e => { try { return (await e.sender.getPrintersAsync()).map(p => ({ name: p.name, isDefault: !!p.isDefault })); } catch { return []; } });

// ---------------------------------------------------------------- shared serial number counters
// Serial numbers that must never repeat (SSCC, case numbers) are reserved from a small JSON file, which can sit in a shared
// folder so several computers count together. A lock file keeps two computers from taking the same numbers.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function counterNext(file, key, start, count) {
  file = file || path.join(app.getPath('userData'), 'counters.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = file + '.lock';
  let fd = null;
  for (let i = 0; i < 100 && fd === null; i++) {
    try { fd = fs.openSync(lock, 'wx'); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 30000) fs.rmSync(lock, { force: true }); } catch {}// left behind by a crash
      await sleep(50);
    }
  }
  if (fd === null) throw new Error('The serial number file is locked by another computer: ' + file);
  try {
    let data = {};
    if (fs.existsSync(file)) { const t = fs.readFileSync(file, 'utf8').trim(); if (t) data = JSON.parse(t); }
    const value = Number.isFinite(+data[key]) ? +data[key] : +start || 0;
    data[key] = value + (+count || 0);
    fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1)); fs.renameSync(file + '.tmp', file);
    return { ok: true, value, path: file };
  } finally { fs.closeSync(fd); fs.rmSync(lock, { force: true }); }
}
ipcMain.handle('label:counter-next', async (_e, file, key, start, count) => { try { return await counterNext(file, String(key), start, count); } catch (err) { return fail(err); } });

// ---------------------------------------------------------------- print log: one CSV line per job (local, or a shared folder)
const defaultLog = () => path.join(app.getPath('userData'), 'print-log.csv');
const LOG_HEAD = 'Time,User,Computer,Label,File,Labels,Records,Copies,Printer,Output,Result\n';
const csv = s => { s = String(s ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
ipcMain.handle('label:log-append', async (_e, entry, logPath) => {
  try {
    const p = logPath || defaultLog();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, '﻿' + LOG_HEAD);
    const row = [new Date().toISOString().replace('T', ' ').slice(0, 19), os.userInfo().username, os.hostname(), entry.label, entry.file, entry.labels, entry.records, entry.copies, entry.printer, entry.output, entry.result];
    fs.appendFileSync(p, row.map(csv).join(',') + '\n');
    return { ok: true, path: p };
  } catch (err) { return fail(err); }
});
ipcMain.handle('label:log-read', async (_e, logPath) => {
  const p = logPath || defaultLog();
  try { return { ok: true, path: p, text: fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/^﻿/, '') : LOG_HEAD }; } catch (err) { return { ...fail(err), path: p }; }
});
module.exports = { runQuery, listTables, sendNetwork, queryNetwork, counterNext, RAW_PS };
